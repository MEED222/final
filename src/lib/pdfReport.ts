import jsPDF from 'jspdf';
import 'jspdf-autotable';
import { formatCurrency, formatPercentage } from './utils';
import { OfferData, ReferenceData } from './analyzer';

export function generateReport(reference: ReferenceData, offers: OfferData[], finalP: number) {
  const doc = new jsPDF();
  
  // Header
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.text('ROYAUME DU MAROC', 105, 20, { align: 'center' });
  doc.setFontSize(12);
  doc.text("Commission d'Appel d'Offres", 105, 28, { align: 'center' });
  
  doc.setFontSize(14);
  doc.text("RAPPORT D'ANALYSE DES OFFRES FINANCIÈRES", 105, 45, { align: 'center' });
  
  // Reference Info
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(`Date: ${new Date().toLocaleDateString('fr-MA')}`, 14, 60);
  doc.text(`Type de marché: ${reference.type === 'travaux' ? 'Travaux' : 'Services / Fournitures'}`, 14, 66);
  doc.text(`Estimation du Maître d'Ouvrage: ${formatCurrency(reference.totalTTC)}`, 14, 72);
  doc.text(`Prix de Référence Calculé (P): ${formatCurrency(finalP)}`, 14, 78);
  
  // Table of Offers
  const tableData = offers
    .sort((a, b) => a.totalTTC - b.totalTTC)
    .map((o, i) => [
      i + 1,
      o.competitorName,
      formatCurrency(o.totalTTC),
      formatPercentage(o.ratio),
      o.status,
      o.isWinner ? 'Attributaire' : (o.errors.length > 0 ? `${o.errors.length} Erreur(s)` : '-')
    ]);

  (doc as any).autoTable({
    startY: 90,
    head: [['Rang', 'Concurrent', 'Montant TTC', 'Écart / P', 'Statut', 'Observation']],
    body: tableData,
    theme: 'grid',
    headStyles: { fillColor: [37, 99, 235] }, // Tailwind blue-600
    styles: { fontSize: 9 },
    alternateRowStyles: { fillColor: [248, 250, 252] } // Tailwind slate-50
  });

  // Errors Details
  let finalY = (doc as any).lastAutoTable.finalY + 15;
  
  const offersWithErrors = offers.filter(o => o.errors.length > 0);
  if (offersWithErrors.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.text('Détail des anomalies et erreurs :', 14, finalY);
    doc.setFont('helvetica', 'normal');
    finalY += 8;
    
    offersWithErrors.forEach(o => {
      if (finalY > 270) {
        doc.addPage();
        finalY = 20;
      }
      doc.setFont('helvetica', 'bold');
      doc.text(`- ${o.competitorName} :`, 14, finalY);
      doc.setFont('helvetica', 'normal');
      finalY += 6;
      
      o.errors.forEach(err => {
        if (finalY > 270) {
          doc.addPage();
          finalY = 20;
        }
        doc.text(`  * ${err}`, 14, finalY);
        finalY += 6;
      });
      finalY += 4;
    });
  }

  // Signatures
  if (finalY > 240) {
    doc.addPage();
    finalY = 20;
  }
  
  doc.setFont('helvetica', 'bold');
  doc.text('Les Membres de la Commission :', 14, finalY + 20);
  
  doc.save('Rapport_Analyse_Marches_Publics.pdf');
}

export function generateCompetitorReport(reference: ReferenceData, offer: OfferData, marketType: 'travaux' | 'services') {
  const doc = new jsPDF();
  
  // Header
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.text('ROYAUME DU MAROC', 105, 20, { align: 'center' });
  doc.setFontSize(12);
  doc.text("Commission d'Appel d'Offres", 105, 28, { align: 'center' });
  
  doc.setFontSize(14);
  doc.text(`ANALYSE DÉTAILLÉE : ${offer.competitorName.toUpperCase()}`, 105, 45, { align: 'center' });
  
  // Reference Info
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(`Date: ${new Date().toLocaleDateString('fr-MA')}`, 14, 60);
  doc.text(`Type de marché: ${marketType === 'travaux' ? 'Travaux' : 'Services / Fournitures'}`, 14, 66);
  doc.text(`Montant de l'offre TTC: ${formatCurrency(offer.totalTTC)}`, 14, 72);
  doc.text(`Statut global: ${offer.status}`, 14, 78);

  let startY = 90;

  // Errors Details
  if (offer.errors.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(220, 38, 38); // Red
    doc.text('Anomalies et erreurs détectées :', 14, startY);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(0, 0, 0);
    startY += 8;
    
    offer.errors.forEach(err => {
      if (startY > 270) {
        doc.addPage();
        startY = 20;
      }
      doc.text(`• ${err}`, 14, startY);
      startY += 6;
    });
    startY += 10;
  }

  // Table of Items
  const lowThreshold = marketType === 'travaux' ? -0.20 : -0.25;
  
  const tableData = reference.items.map(refItem => {
    const offerItem = offer.items.find(i => i.id === refItem.id || (i.designation && refItem.designation && i.designation.toLowerCase() === refItem.designation.toLowerCase()));
    const refTotal = (Number(refItem.quantity) || 0) * (Number(refItem.unitPrice) || 0);
    
    let ecartFormatted = '-';
    let itemStatus = 'Manquant';

    if (offerItem && refTotal > 0) {
      const ecartPct = ((Number(offerItem.totalPrice) || 0) - refTotal) / refTotal;
      ecartFormatted = formatPercentage(ecartPct);
      if (ecartPct > 0.20) itemStatus = 'Excessif';
      else if (ecartPct < lowThreshold) itemStatus = 'Anormalement bas';
      else itemStatus = 'Normal';
    }

    return [
      refItem.id,
      refItem.designation.substring(0, 40) + (refItem.designation.length > 40 ? '...' : ''),
      refItem.quantity.toString(),
      formatCurrency(refItem.unitPrice),
      offerItem ? formatCurrency(offerItem.unitPrice) : '-',
      ecartFormatted,
      itemStatus
    ];
  });

  (doc as any).autoTable({
    startY: startY,
    head: [['N°', 'Désignation', 'Qté', 'Prix Unitaire Réf', 'Prix Unitaire Offre', 'Écart', 'Statut']],
    body: tableData,
    theme: 'grid',
    headStyles: { fillColor: [37, 99, 235] }, // Tailwind blue-600
    styles: { fontSize: 8 },
    alternateRowStyles: { fillColor: [248, 250, 252] }, // Tailwind slate-50
    didParseCell: function(data: any) {
      if (data.section === 'body' && data.column.index === 6) {
        const status = data.cell.raw;
        if (status === 'Excessif') {
          data.cell.styles.textColor = [220, 38, 38]; // Red
          data.cell.styles.fontStyle = 'bold';
        } else if (status === 'Anormalement bas') {
          data.cell.styles.textColor = [217, 119, 6]; // Amber
          data.cell.styles.fontStyle = 'bold';
        } else if (status === 'Normal') {
          data.cell.styles.textColor = [5, 150, 105]; // Emerald
        }
      }
    }
  });

  doc.save(`Analyse_Detaillee_${offer.competitorName.replace(/\s+/g, '_')}.pdf`);
}
