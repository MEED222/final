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
    doc.text('Détail des anomalies et erreurs de calcul :', 14, finalY);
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
