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
    let calculatedTotalHT = 0;

    offer.items.forEach(item => {
      const refItem = reference.items.find(r => r.id === item.id || r.designation.toLowerCase() === item.designation.toLowerCase());
      
      if (!refItem) {
        offer.errors.push(`Ligne inconnue: ${item.designation}`);
        return;
      }
      
      if (item.unit && refItem.unit && item.unit.toLowerCase() !== refItem.unit.toLowerCase()) {
        offer.errors.push(`Unité modifiée sur ${item.id}: ${item.unit} au lieu de ${refItem.unit}`);
      }
      
      if (item.quantity !== refItem.quantity) {
        offer.errors.push(`Quantité modifiée sur ${item.id}: ${item.quantity} au lieu de ${refItem.quantity}`);
      }

      const expectedTotal = item.quantity * item.unitPrice;
      if (Math.abs(expectedTotal - item.totalPrice) > 0.1) {
        offer.errors.push(`Erreur de calcul sur ${item.id}: ${item.quantity} x ${item.unitPrice} = ${expectedTotal.toFixed(2)} (déclaré: ${item.totalPrice})`);
      }
      
      calculatedTotalHT += item.totalPrice;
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

  // 4. Determine Winner
  const conformes = offers.filter(o => o.status === 'Conforme').sort((a, b) => a.totalTTC - b.totalTTC);
  if (conformes.length > 0) {
    conformes[0].isWinner = true;
  }

  return { finalP, analyzedOffers: offers };
}
