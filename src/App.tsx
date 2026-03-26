import React, { useState, useEffect } from 'react';
import { FileText, Upload, Settings, BarChart3, FileCheck, Download, AlertCircle, CheckCircle2, ChevronRight, Loader2, FileSpreadsheet, ShieldCheck } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { parseFile } from './lib/parser';
import { callGroq, buildReferencePrompt, buildOfferPrompt } from './lib/groq';
import { analyzeOffers, ReferenceData, OfferData } from './lib/analyzer';
import { generateReport } from './lib/pdfReport';
import { formatCurrency, formatPercentage, cn } from './lib/utils';

type Step = 'setup' | 'offers' | 'analysis' | 'results';

export default function App() {
  const [currentStep, setCurrentStep] = useState<Step>('setup');
  const [apiKey, setApiKey] = useState(() => localStorage.getItem('groq_api_key') || '');
  const [marketType, setMarketType] = useState<'travaux' | 'services'>('travaux');
  
  const [referenceData, setReferenceData] = useState<ReferenceData | null>(null);
  const [offers, setOffers] = useState<OfferData[]>([]);
  const [finalP, setFinalP] = useState<number>(0);
  
  const [loading, setLoading] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Save API key on change
  useEffect(() => {
    if (apiKey) localStorage.setItem('groq_api_key', apiKey);
  }, [apiKey]);

  const handleReferenceUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    if (file.size > 15 * 1024 * 1024) {
      setError("Le fichier est trop volumineux (max 15MB).");
      return;
    }

    try {
      setError(null);
      setLoading(true);
      
      const text = await parseFile(file, setLoadingMsg);
      setLoadingMsg("Analyse par l'IA Groq...");
      
      const prompt = buildReferencePrompt(text);
      const data = await callGroq(apiKey, prompt, setLoadingMsg);
      
      setReferenceData({
        type: marketType,
        items: data.items || [],
        totalHT: data.totalHT || 0,
        tvaRate: data.tvaRate || 0.2,
        totalTTC: data.totalTTC || 0
      });
      
    } catch (err: any) {
      setError(err.message || "Erreur lors de l'analyse du bordereau.");
    } finally {
      setLoading(false);
      setLoadingMsg('');
      e.target.value = ''; // Reset input
    }
  };

  const handleOffersUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    try {
      setError(null);
      setLoading(true);
      
      const newOffers: OfferData[] = [];
      
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        if (file.size > 15 * 1024 * 1024) {
          setError(`Le fichier ${file.name} est trop volumineux (max 15MB). Ignoré.`);
          continue;
        }

        setLoadingMsg(`Traitement de l'offre ${i + 1}/${files.length} : ${file.name}...`);
        
        const text = await parseFile(file, (msg) => setLoadingMsg(`[${file.name}] ${msg}`));
        const prompt = buildOfferPrompt(text);
        const data = await callGroq(apiKey, prompt, (msg) => setLoadingMsg(`[${file.name}] ${msg}`));
        
        newOffers.push({
          ...data,
          id: Math.random().toString(36).substring(7),
          fileName: file.name,
          errors: [],
          abnormal: [],
          status: 'Conforme',
          ratio: 0
        });
      }
      
      setOffers(prev => [...prev, ...newOffers]);
      
    } catch (err: any) {
      setError(err.message || "Erreur lors de l'analyse des offres.");
    } finally {
      setLoading(false);
      setLoadingMsg('');
      e.target.value = ''; // Reset input
    }
  };

  const runAnalysis = () => {
    if (!referenceData || offers.length === 0) return;
    
    setLoading(true);
    setLoadingMsg("Calcul des écarts et vérification réglementaire...");
    
    setTimeout(() => {
      try {
        const { finalP: p, analyzedOffers } = analyzeOffers(referenceData, offers);
        setFinalP(p);
        setOffers([...analyzedOffers]);
        setCurrentStep('analysis');
      } catch (err: any) {
        setError(err.message || "Erreur lors de l'analyse.");
      } finally {
        setLoading(false);
        setLoadingMsg('');
      }
    }, 500); // Small delay for UI feedback
  };

  const removeOffer = (id: string) => {
    setOffers(offers.filter(o => o.id !== id));
  };

  const steps = [
    { id: 'setup', label: 'Configuration', icon: Settings },
    { id: 'offers', label: 'Offres', icon: Upload },
    { id: 'analysis', label: 'Analyse', icon: BarChart3 },
    { id: 'results', label: 'Résultats', icon: FileCheck },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans">
      {/* Loading Overlay */}
      <AnimatePresence>
        {loading && (
          <motion.div 
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-white/80 backdrop-blur-sm"
          >
            <div className="flex flex-col items-center p-8 bg-white rounded-2xl shadow-xl border border-slate-100 max-w-sm w-full text-center">
              <Loader2 className="w-12 h-12 text-blue-600 animate-spin mb-4" />
              <h3 className="text-lg font-semibold text-slate-800 mb-2">Traitement en cours</h3>
              <p className="text-sm text-slate-500">{loadingMsg}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-40 shadow-sm">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center text-white shadow-inner">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h1 className="font-bold text-lg leading-tight text-slate-900">Maroc Marchés Publics</h1>
              <p className="text-xs text-slate-500 font-medium">Analyseur IA & Conformité</p>
            </div>
          </div>
          
          {/* Stepper Desktop */}
          <div className="hidden md:flex items-center gap-2">
            {steps.map((step, idx) => {
              const Icon = step.icon;
              const isActive = currentStep === step.id;
              const isPast = steps.findIndex(s => s.id === currentStep) > idx;
              
              return (
                <React.Fragment key={step.id}>
                  <div className={cn(
                    "flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium transition-colors",
                    isActive ? "bg-blue-50 text-blue-700" : 
                    isPast ? "text-slate-600" : "text-slate-400"
                  )}>
                    <Icon className="w-4 h-4" />
                    <span>{step.label}</span>
                  </div>
                  {idx < steps.length - 1 && <ChevronRight className="w-4 h-4 text-slate-300" />}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-8">
        
        {/* Global Error Alert */}
        <AnimatePresence>
          {error && (
            <motion.div 
              initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}
              className="mb-6 p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3 text-red-800"
            >
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <div className="flex-1">
                <h4 className="font-semibold text-sm">Une erreur est survenue</h4>
                <p className="text-sm opacity-90">{error}</p>
              </div>
              <button onClick={() => setError(null)} className="text-red-500 hover:text-red-700">×</button>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          
          {/* Main Content Area */}
          <div className="lg:col-span-8 space-y-6">
            
            {/* STEP 1: SETUP */}
            {currentStep === 'setup' && (
              <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="space-y-6">
                
                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
                  <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
                    <Settings className="w-5 h-5 text-blue-600" />
                    Configuration de l'IA
                  </h2>
                  <div className="space-y-4">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Clé API Groq</label>
                      <input 
                        type="password" 
                        value={apiKey}
                        onChange={(e) => setApiKey(e.target.value)}
                        placeholder="gsk_..."
                        className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all"
                      />
                      <p className="text-xs text-slate-500 mt-1.5">Nécessaire pour l'analyse OCR et l'extraction intelligente. Obtenez-la sur console.groq.com.</p>
                    </div>
                  </div>
                </div>

                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
                  <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
                    <FileSpreadsheet className="w-5 h-5 text-blue-600" />
                    Bordereau de Référence (Estimation)
                  </h2>
                  
                  <div className="space-y-5">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Type de Marché</label>
                      <select 
                        value={marketType}
                        onChange={(e) => setMarketType(e.target.value as any)}
                        className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"
                      >
                        <option value="travaux">Travaux (Seuils: -20% / +20%)</option>
                        <option value="services">Services / Fournitures (Seuils: -25% / +20%)</option>
                      </select>
                    </div>

                    {!referenceData ? (
                      <div className="border-2 border-dashed border-slate-300 rounded-xl p-8 text-center hover:bg-slate-50 transition-colors relative">
                        <input 
                          type="file" 
                          accept=".pdf,.xlsx,.xls,.csv"
                          onChange={handleReferenceUpload}
                          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                        />
                        <Upload className="w-8 h-8 text-slate-400 mx-auto mb-3" />
                        <p className="text-sm font-medium text-slate-700">Cliquez ou glissez le bordereau estimatif</p>
                        <p className="text-xs text-slate-500 mt-1">Formats supportés: PDF, Excel (XLSX, CSV)</p>
                      </div>
                    ) : (
                      <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex items-start gap-3">
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                        <div className="flex-1">
                          <h4 className="font-medium text-emerald-900">Bordereau analysé avec succès</h4>
                          <div className="mt-2 grid grid-cols-2 gap-4 text-sm">
                            <div>
                              <span className="text-emerald-700/70 block text-xs">Lignes extraites</span>
                              <span className="font-semibold text-emerald-900">{referenceData.items.length} articles</span>
                            </div>
                            <div>
                              <span className="text-emerald-700/70 block text-xs">Estimation TTC</span>
                              <span className="font-semibold text-emerald-900">{formatCurrency(referenceData.totalTTC)}</span>
                            </div>
                          </div>
                        </div>
                        <button 
                          onClick={() => setReferenceData(null)}
                          className="text-emerald-600 hover:text-emerald-800 text-sm font-medium underline"
                        >
                          Remplacer
                        </button>
                      </div>
                    )}
                  </div>

                  {referenceData && (
                    <div className="mt-6 flex justify-end">
                      <button 
                        onClick={() => setCurrentStep('offers')}
                        className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-xl font-medium flex items-center gap-2 transition-colors shadow-sm"
                      >
                        Continuer vers les offres
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </motion.div>
            )}

            {/* STEP 2: OFFERS */}
            {currentStep === 'offers' && (
              <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="space-y-6">
                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
                  <div className="flex items-center justify-between mb-6">
                    <h2 className="text-lg font-semibold flex items-center gap-2">
                      <FileText className="w-5 h-5 text-blue-600" />
                      Offres des Concurrents
                    </h2>
                    <span className="bg-slate-100 text-slate-600 px-3 py-1 rounded-full text-sm font-medium">
                      {offers.length} offre(s)
                    </span>
                  </div>

                  <div className="border-2 border-dashed border-slate-300 rounded-xl p-8 text-center hover:bg-slate-50 transition-colors relative mb-6">
                    <input 
                      type="file" 
                      multiple
                      accept=".pdf,.xlsx,.xls,.csv"
                      onChange={handleOffersUpload}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    />
                    <Upload className="w-8 h-8 text-slate-400 mx-auto mb-3" />
                    <p className="text-sm font-medium text-slate-700">Ajouter des offres concurrentes</p>
                    <p className="text-xs text-slate-500 mt-1">Sélectionnez plusieurs fichiers PDF ou Excel</p>
                  </div>

                  {offers.length > 0 && (
                    <div className="space-y-3">
                      {offers.map((offer) => (
                        <div key={offer.id} className="flex items-center justify-between p-4 bg-slate-50 border border-slate-200 rounded-xl">
                          <div>
                            <h4 className="font-semibold text-slate-800">{offer.competitorName}</h4>
                            <p className="text-xs text-slate-500">{offer.fileName} • {formatCurrency(offer.totalTTC)} TTC</p>
                          </div>
                          <button 
                            onClick={() => removeOffer(offer.id)}
                            className="text-slate-400 hover:text-red-500 transition-colors p-2"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="mt-8 flex justify-between items-center pt-6 border-t border-slate-100">
                    <button 
                      onClick={() => setCurrentStep('setup')}
                      className="text-slate-500 hover:text-slate-800 font-medium text-sm"
                    >
                      ← Retour
                    </button>
                    <button 
                      onClick={runAnalysis}
                      disabled={offers.length === 0}
                      className="bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white px-6 py-2.5 rounded-xl font-medium flex items-center gap-2 transition-colors shadow-sm"
                    >
                      Lancer l'Analyse
                      <BarChart3 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </motion.div>
            )}

            {/* STEP 3: ANALYSIS */}
            {currentStep === 'analysis' && (
              <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="space-y-6">
                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
                  <h2 className="text-lg font-semibold mb-6 flex items-center gap-2">
                    <BarChart3 className="w-5 h-5 text-blue-600" />
                    Détail de l'Analyse
                  </h2>

                  <div className="space-y-4">
                    {offers.map((offer) => (
                      <div key={offer.id} className="p-5 border border-slate-200 rounded-xl hover:border-blue-200 transition-colors">
                        <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
                          <div>
                            <h3 className="font-bold text-slate-800 text-lg">{offer.competitorName}</h3>
                            <p className="text-sm text-slate-500">Écart / Réf: <span className="font-medium text-slate-700">{formatPercentage(offer.ratio)}</span></p>
                          </div>
                          <span className={cn(
                            "px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider",
                            offer.status === 'Conforme' ? "bg-emerald-100 text-emerald-800" :
                            offer.status === 'Anormalement Bas' ? "bg-amber-100 text-amber-800" :
                            "bg-red-100 text-red-800"
                          )}>
                            {offer.status}
                          </span>
                        </div>

                        {offer.errors.length > 0 ? (
                          <div className="bg-red-50 rounded-lg p-4 border border-red-100">
                            <h4 className="text-xs font-bold text-red-800 uppercase tracking-wider mb-2 flex items-center gap-1">
                              <AlertCircle className="w-3.5 h-3.5" />
                              Erreurs détectées ({offer.errors.length})
                            </h4>
                            <ul className="space-y-1.5">
                              {offer.errors.map((err, i) => (
                                <li key={i} className="text-sm text-red-700 flex items-start gap-2">
                                  <span className="text-red-400 mt-0.5">•</span>
                                  {err}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : (
                          <div className="bg-emerald-50 rounded-lg p-3 border border-emerald-100 flex items-center gap-2 text-emerald-700 text-sm font-medium">
                            <CheckCircle2 className="w-4 h-4" />
                            Aucune erreur de calcul détectée.
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="mt-8 flex justify-between items-center pt-6 border-t border-slate-100">
                    <button 
                      onClick={() => setCurrentStep('offers')}
                      className="text-slate-500 hover:text-slate-800 font-medium text-sm"
                    >
                      ← Modifier les offres
                    </button>
                    <button 
                      onClick={() => setCurrentStep('results')}
                      className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-xl font-medium flex items-center gap-2 transition-colors shadow-sm"
                    >
                      Voir le Classement
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </motion.div>
            )}

            {/* STEP 4: RESULTS */}
            {currentStep === 'results' && (
              <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="space-y-6">
                
                {/* Winner Card */}
                {offers.find(o => o.isWinner) ? (
                  <div className="bg-gradient-to-br from-emerald-500 to-emerald-700 p-1 rounded-2xl shadow-lg">
                    <div className="bg-white p-6 rounded-[14px] h-full">
                      <div className="flex items-center gap-2 text-emerald-600 font-bold uppercase tracking-wider text-sm mb-2">
                        <span>🏆</span> Attributaire Pressenti (Moins-disant conforme)
                      </div>
                      <h2 className="text-2xl font-bold text-slate-900 mb-1">
                        {offers.find(o => o.isWinner)?.competitorName}
                      </h2>
                      <p className="text-slate-600 font-medium">
                        Montant de l'offre : <span className="text-slate-900 font-bold">{formatCurrency(offers.find(o => o.isWinner)?.totalTTC || 0)}</span>
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="bg-red-50 border border-red-200 p-6 rounded-2xl text-center">
                    <AlertCircle className="w-8 h-8 text-red-500 mx-auto mb-3" />
                    <h3 className="text-lg font-bold text-red-900">Appel d'offres infructueux</h3>
                    <p className="text-red-700 mt-1">Aucun candidat ne présente une offre conforme.</p>
                  </div>
                )}

                {/* Full Ranking */}
                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="flex items-center justify-between mb-6">
                    <h2 className="text-lg font-semibold flex items-center gap-2">
                      <FileCheck className="w-5 h-5 text-blue-600" />
                      Classement Général
                    </h2>
                    <button 
                      onClick={() => referenceData && generateReport(referenceData, offers, finalP)}
                      className="text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 px-4 py-2 rounded-lg text-sm font-semibold flex items-center gap-2 transition-colors"
                    >
                      <Download className="w-4 h-4" />
                      Exporter PDF
                    </button>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-y border-slate-200 text-sm font-semibold text-slate-600">
                          <th className="py-3 px-4">Rang</th>
                          <th className="py-3 px-4">Concurrent</th>
                          <th className="py-3 px-4 text-right">Montant TTC</th>
                          <th className="py-3 px-4 text-center">Statut</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {offers.sort((a, b) => a.totalTTC - b.totalTTC).map((offer, idx) => (
                          <tr key={offer.id} className="hover:bg-slate-50/50 transition-colors">
                            <td className="py-3 px-4 font-medium text-slate-500">#{idx + 1}</td>
                            <td className="py-3 px-4 font-semibold text-slate-800">{offer.competitorName}</td>
                            <td className="py-3 px-4 text-right font-medium text-slate-700">{formatCurrency(offer.totalTTC)}</td>
                            <td className="py-3 px-4 text-center">
                              <span className={cn(
                                "px-2.5 py-1 rounded-full text-xs font-bold uppercase tracking-wider inline-block",
                                offer.status === 'Conforme' ? "bg-emerald-100 text-emerald-800" :
                                offer.status === 'Anormalement Bas' ? "bg-amber-100 text-amber-800" :
                                "bg-red-100 text-red-800"
                              )}>
                                {offer.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="flex justify-start pt-4">
                  <button 
                    onClick={() => setCurrentStep('analysis')}
                    className="text-slate-500 hover:text-slate-800 font-medium text-sm"
                  >
                    ← Retour à l'analyse
                  </button>
                </div>

              </motion.div>
            )}

          </div>

          {/* Sidebar / Info Panel */}
          <div className="lg:col-span-4 space-y-6">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
              <h3 className="font-semibold text-slate-800 mb-4 text-sm uppercase tracking-wider">Résumé du Marché</h3>
              
              {referenceData ? (
                <div className="space-y-4">
                  <div>
                    <span className="text-xs text-slate-500 block mb-1">Type</span>
                    <span className="font-medium text-slate-800 capitalize">{referenceData.type}</span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block mb-1">Estimation (TTC)</span>
                    <span className="font-semibold text-slate-800 text-lg">{formatCurrency(referenceData.totalTTC)}</span>
                  </div>
                  {finalP > 0 && (
                    <div className="pt-4 border-t border-slate-100">
                      <span className="text-xs text-slate-500 block mb-1">Prix de Référence (P)</span>
                      <span className="font-bold text-blue-600 text-xl">{formatCurrency(finalP)}</span>
                      <p className="text-xs text-slate-400 mt-1">Calculé selon la réglementation en vigueur.</p>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-sm text-slate-500 italic">Veuillez configurer le bordereau de référence à l'étape 1.</p>
              )}
            </div>

            <div className="bg-slate-800 text-slate-100 p-5 rounded-2xl shadow-sm">
              <h3 className="font-semibold text-white mb-3 text-sm uppercase tracking-wider flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-blue-400" />
                Réglementation
              </h3>
              <ul className="space-y-3 text-sm text-slate-300">
                <li className="flex items-start gap-2">
                  <span className="text-blue-400 mt-0.5">•</span>
                  Vérification arithmétique ligne par ligne (Qté × PU).
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-blue-400 mt-0.5">•</span>
                  Détection des offres anormalement basses ou excessives.
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-blue-400 mt-0.5">•</span>
                  Calcul du prix de référence P = (Estimation + Moyenne retenue) / 2.
                </li>
              </ul>
            </div>
          </div>

        </div>
      </main>
    </div>
  );
}
