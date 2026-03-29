export interface Item {
  id: string;
  designation: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface ReferenceData {
  type: 'travaux' | 'services';
  items: Item[];
  totalHT: number;
  tvaRate: number;
  totalTTC: number;
}

export interface OfferData {
  id: string;
  fileName: string;
  competitorName: string;
  items: Item[];
  totalHT: number;
  tvaRate: number;
  totalTTC: number;
  
  // Computed fields
  errors: string[];
  itemErrors: Record<string, string[]>;
  abnormal: string[];
  status: 'Conforme' | 'Anormalement Bas' | 'Excessif';
  ratio: number;
  isWinner?: boolean;
}

export function analyzeOffers(reference: ReferenceData, offers: OfferData[]): { finalP: number, analyzedOffers: OfferData[] } {
  const lowThreshold = reference.type === 'travaux' ? -0.20 : -0.25;
  const highThreshold = 0.20;

  // 1. Line-by-line checks & Math checks for each offer
  offers.forEach(offer => {
    offer.errors = [];
    offer.abnormal = [];
    offer.itemErrors = {};
    let calculatedTotalHT = 0;

    offer.items.forEach(item => {
      offer.itemErrors[item.id] = [];
      const normalize = (str: string) => {
        if (!str) return '';
        return str
          .normalize("NFD").replace(/[\u0300-\u036f]/g, "") // remove accents
          .replace(/[^a-z0-9]/gi, '') // keep only letters and numbers
          .toLowerCase();
      };
      
      const refItem = reference.items.find(r => r.id === item.id || normalize(r.designation) === normalize(item.designation));
      
      if (!refItem) {
        offer.itemErrors[item.id].push(`Ligne inconnue`);
        offer.errors.push(`Ligne inconnue: ${item.designation}`);
        return;
      }
      
      if (normalize(item.designation) !== normalize(refItem.designation)) {
        offer.itemErrors[item.id].push(`Désignation modifiée`);
        offer.errors.push(`Désignation modifiée sur l'article ${item.id} : "${item.designation}" au lieu de "${refItem.designation}"`);
      }
      
      if (item.unit && refItem.unit && normalize(item.unit) !== normalize(refItem.unit)) {
        offer.itemErrors[item.id].push(`Unité modifiée`);
        offer.errors.push(`Unité modifiée sur ${item.id}: ${item.unit} au lieu de ${refItem.unit}`);
      }
      
      const offerQty = Number(item.quantity) || 0;
      const refQty = Number(refItem.quantity) || 0;
      
      if (Math.abs(offerQty - refQty) > 0.001) {
        offer.itemErrors[item.id].push(`Qté modifiée`);
        offer.errors.push(`Quantité modifiée sur ${item.id}: ${offerQty} au lieu de ${refQty}`);
      }

      const offerUP = Number(item.unitPrice) || 0;
      const offerTP = Number(item.totalPrice) || 0;
      const expectedTotal = offerQty * offerUP;
      
      if (Math.abs(expectedTotal - offerTP) > 0.5) {
        offer.itemErrors[item.id].push(`Erreur calcul`);
        offer.errors.push(`Erreur de calcul sur ${item.id}: ${offerQty} x ${offerUP} = ${expectedTotal.toFixed(2)} (déclaré: ${offerTP})`);
      }
      
      calculatedTotalHT += offerTP;
    });

    // Check total TTC
    const expectedTTC = calculatedTotalHT * (1 + (offer.tvaRate || 0.2));
    if (Math.abs(expectedTTC - offer.totalTTC) > 1.0) {
      offer.errors.push(`Erreur Total TTC: calculé ${expectedTTC.toFixed(2)} vs déclaré ${offer.totalTTC}`);
    }
  });

  // 2. Moroccan Reference Price Calculation (2-pass)
  const estimation = reference.totalTTC;

  // Pass 1: Average of all offers
  let avg1 = offers.reduce((sum, o) => sum + o.totalTTC, 0) / Math.max(1, offers.length);
  let p1 = (estimation + avg1) / 2;

  // Filter abnormal for Pass 2
  const retainedOffers = offers.filter(o => {
    const ratio = (o.totalTTC - p1) / p1;
    return ratio >= lowThreshold && ratio <= highThreshold;
  });

  // Pass 2: Final Reference Price
  let finalP = estimation;
  if (retainedOffers.length > 0) {
    let avg2 = retainedOffers.reduce((sum, o) => sum + o.totalTTC, 0) / retainedOffers.length;
    finalP = (estimation + avg2) / 2;
  }

  // 3. Final Status Assignment
  offers.forEach(offer => {
    const ratio = (offer.totalTTC - finalP) / finalP;
    offer.ratio = ratio;
    
    if (ratio < lowThreshold) {
      offer.status = 'Anormalement Bas';
    } else if (ratio > highThreshold) {
      offer.status = 'Excessif';
    } else {
      offer.status = 'Conforme';
    }
  });

  // 4. Determine Winner (Moins-disant)
  // L'offre la moins-disante est celle qui est la moins chère parmi les offres conformes.
  const conformes = offers.filter(o => o.status === 'Conforme');
  if (conformes.length > 0) {
    conformes.sort((a, b) => a.totalTTC - b.totalTTC);
    conformes[0].isWinner = true;
  }

  return { finalP, analyzedOffers: offers };
}
