import React, { useState, useEffect } from 'react';
import { FileText, Upload, Settings, BarChart3, FileCheck, Download, AlertCircle, CheckCircle2, ChevronRight, Loader2, FileSpreadsheet, ShieldCheck, Filter } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { parseFile } from './lib/parser';
import { callAI, AIProvider, PROVIDERS, buildReferencePrompt, buildOfferPrompt } from './lib/ai';
import { analyzeOffers, ReferenceData, OfferData } from './lib/analyzer';
import { generateReport, generateCompetitorReport } from './lib/pdfReport';
import { formatCurrency, formatPercentage, cn } from './lib/utils';

type Step = 'setup' | 'offers' | 'analysis' | 'results';

export default function App() {
  const [currentStep, setCurrentStep] = useState<Step>('setup');
  const [provider, setProvider] = useState<AIProvider>(() => (localStorage.getItem('ai_provider') as AIProvider) || 'openai');
  const [apiKey, setApiKey] = useState(() => localStorage.getItem(`${provider}_api_key`) || '');
  const [marketType, setMarketType] = useState<'travaux' | 'services'>('travaux');
  
  const [referenceData, setReferenceData] = useState<ReferenceData | null>(null);
  const [offers, setOffers] = useState<OfferData[]>([]);
  const [finalP, setFinalP] = useState<number>(0);
  
  const [loading, setLoading] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [itemFilters, setItemFilters] = useState<Record<string, 'all' | 'normal' | 'low' | 'high'>>({});

  // Save API key on change
  useEffect(() => {
    if (apiKey) localStorage.setItem(`${provider}_api_key`, apiKey);
  }, [apiKey, provider]);

  // Update API key when provider changes
  const handleProviderChange = (newProvider: AIProvider) => {
    setProvider(newProvider);
    localStorage.setItem('ai_provider', newProvider);
    setApiKey(localStorage.getItem(`${newProvider}_api_key`) || '');
  };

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
      setLoadingMsg(`Analyse par l'IA (${PROVIDERS.find(p => p.id === provider)?.name})...`);
      
      const prompt = buildReferencePrompt(text);
      const data = await callAI(provider, apiKey, prompt, setLoadingMsg);
      
      const items = data.items || [];
      const calculatedHT = items.reduce((sum: number, item: any) => sum + ((Number(item.quantity) || 0) * (Number(item.unitPrice) || 0)), 0);
      const tvaRate = data.tvaRate || 0.2;
      const calculatedTTC = calculatedHT * (1 + tvaRate);

      setReferenceData({
        type: marketType,
        items: items,
        totalHT: data.totalHT || calculatedHT,
        tvaRate: tvaRate,
        totalTTC: data.totalTTC || calculatedTTC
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
        const data = await callAI(provider, apiKey, prompt, (msg) => setLoadingMsg(`[${file.name}] ${msg}`));
        
        const items = data.items || [];
        const calculatedHT = items.reduce((sum: number, item: any) => sum + ((Number(item.quantity) || 0) * (Number(item.unitPrice) || 0)), 0);
        const tvaRate = data.tvaRate || 0.2;
        const calculatedTTC = calculatedHT * (1 + tvaRate);

        newOffers.push({
          ...data,
          items: items,
          totalHT: data.totalHT || calculatedHT,
          tvaRate: tvaRate,
          totalTTC: data.totalTTC || calculatedTTC,
          id: Math.random().toString(36).substring(7),
          fileName: file.name,
          errors: [],
          itemErrors: {},
          abnormal: [],
          status: 'Conforme',
          ratio: 0
        });

        // Add a small delay between files to avoid hitting the API rate limit too quickly
        if (i < files.length - 1) {
          setLoadingMsg(`Pause de sécurité avant le fichier suivant...`);
          await new Promise(resolve => setTimeout(resolve, 3000));
        }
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
                      <label className="block text-sm font-medium text-slate-700 mb-1">Fournisseur d'IA</label>
                      <select 
                        value={provider}
                        onChange={(e) => handleProviderChange(e.target.value as AIProvider)}
                        className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none mb-4"
                      >
                        {PROVIDERS.map(p => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Clé API {PROVIDERS.find(p => p.id === provider)?.name}</label>
                      <input 
                        type="password" 
                        value={apiKey}
                        onChange={(e) => setApiKey(e.target.value)}
                        placeholder={PROVIDERS.find(p => p.id === provider)?.placeholder}
                        className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all"
                      />
                      <p className="text-xs text-slate-500 mt-1.5">
                        Nécessaire pour l'analyse OCR et l'extraction intelligente. Obtenez-la sur{' '}
                        <a href={PROVIDERS.find(p => p.id === provider)?.link} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">
                          ce lien
                        </a>.
                      </p>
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
                    <div className="mt-6 border border-slate-200 rounded-xl overflow-hidden">
                      <div className="bg-slate-50 px-4 py-3 border-b border-slate-200 font-semibold text-slate-700">
                        Détail du Bordereau Estimatif
                      </div>
                      <div className="overflow-x-auto max-h-96">
                        <table className="w-full text-left text-sm">
                          <thead className="bg-slate-100 sticky top-0 shadow-sm">
                            <tr>
                              <th className="py-2 px-4 font-medium text-slate-600">N°</th>
                              <th className="py-2 px-4 font-medium text-slate-600">Désignation</th>
                              <th className="py-2 px-4 font-medium text-slate-600">Unité</th>
                              <th className="py-2 px-4 font-medium text-slate-600 text-right">Qté</th>
                              <th className="py-2 px-4 font-medium text-slate-600 text-right">Prix Unitaire</th>
                              <th className="py-2 px-4 font-medium text-slate-600 text-right">Prix Total</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {referenceData.items.map((item, i) => (
                              <tr key={i} className="hover:bg-slate-50">
                                <td className="py-2 px-4">{item.id}</td>
                                <td className="py-2 px-4">{item.designation}</td>
                                <td className="py-2 px-4">{item.unit}</td>
                                <td className="py-2 px-4 text-right">{item.quantity}</td>
                                <td className="py-2 px-4 text-right">{formatCurrency(item.unitPrice)}</td>
                                <td className="py-2 px-4 text-right font-medium">{formatCurrency(item.totalPrice)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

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
                    <div className="space-y-6">
                      {offers.map((offer) => (
                        <div key={offer.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
                          <div className="flex items-center justify-between p-4 bg-slate-50 border-b border-slate-200">
                            <div>
                              <h4 className="font-semibold text-slate-800 text-lg">{offer.competitorName}</h4>
                              <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2 mt-1">
                                <span>{offer.fileName}</span>
                                <span>•</span>
                                <span>Total TTC: <span className="font-bold text-slate-700">{formatCurrency(offer.totalTTC)}</span></span>
                                {referenceData && (
                                  <span className={cn(
                                    "px-2 py-0.5 rounded font-medium",
                                    offer.totalTTC > referenceData.totalTTC ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-700"
                                  )}>
                                    Écart: {formatCurrency(offer.totalTTC - referenceData.totalTTC)} ({formatPercentage((offer.totalTTC - referenceData.totalTTC) / referenceData.totalTTC)})
                                  </span>
                                )}
                              </div>
                            </div>
                            <button 
                              onClick={() => removeOffer(offer.id)}
                              className="text-slate-400 hover:text-red-500 transition-colors p-2"
                              title="Supprimer cette offre"
                            >
                              ×
                            </button>
                          </div>
                          <div className="overflow-x-auto max-h-64">
                            <table className="w-full text-left text-sm">
                              <thead className="bg-slate-100 sticky top-0 shadow-sm">
                                <tr>
                                  <th className="py-2 px-4 font-medium text-slate-600">N°</th>
                                  <th className="py-2 px-4 font-medium text-slate-600">Désignation</th>
                                  <th className="py-2 px-4 font-medium text-slate-600 text-right">Prix Unitaire</th>
                                  <th className="py-2 px-4 font-medium text-slate-600 text-right">Prix Total</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {offer.items.map((item, i) => (
                                  <tr key={i} className="hover:bg-slate-50">
                                    <td className="py-2 px-4">{item.id}</td>
                                    <td className="py-2 px-4">{item.designation}</td>
                                    <td className="py-2 px-4 text-right">{formatCurrency(item.unitPrice)}</td>
                                    <td className="py-2 px-4 text-right font-medium">{formatCurrency(item.totalPrice)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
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
                            Aucune erreur détectée (calculs, quantités, unités, désignations conformes).
                          </div>
                        )}

                        {/* Detailed Analysis Table */}
                        {referenceData && (
                          <div className="mt-4">
                            <div className="flex items-center justify-between mb-4">
                              <div className="flex items-center gap-2">
                                <Filter className="w-4 h-4 text-slate-500" />
                                <select
                                  value={itemFilters[offer.id] || 'all'}
                                  onChange={(e) => setItemFilters({...itemFilters, [offer.id]: e.target.value as any})}
                                  className="text-sm border-slate-200 rounded-lg py-1.5 pl-3 pr-8 focus:ring-2 focus:ring-blue-500 outline-none bg-slate-50"
                                >
                                  <option value="all">Tous les articles</option>
                                  <option value="normal">Articles normaux</option>
                                  <option value="low">Anormalement bas</option>
                                  <option value="high">Excessifs</option>
                                </select>
                              </div>
                              <button
                                onClick={() => generateCompetitorReport(referenceData, offer, marketType)}
                                className="flex items-center gap-2 px-3 py-1.5 bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 text-sm font-medium transition-colors shadow-sm"
                              >
                                <Download className="w-4 h-4" />
                                Imprimer l'analyse
                              </button>
                            </div>
                            
                            <div className="overflow-x-auto border border-slate-200 rounded-xl">
                              <table className="w-full text-left text-sm">
                                <thead className="bg-slate-50 border-b border-slate-200">
                                  <tr>
                                    <th className="py-3 px-4 font-medium text-slate-600">N°</th>
                                    <th className="py-3 px-4 font-medium text-slate-600">Désignation</th>
                                    <th className="py-3 px-4 font-medium text-slate-600">Unité</th>
                                    <th className="py-3 px-4 font-medium text-slate-600 text-right">Quantité</th>
                                    <th className="py-3 px-4 font-medium text-slate-600 text-right">Prix Unitaire Réf</th>
                                    <th className="py-3 px-4 font-medium text-slate-600 text-right">Prix Unitaire Offre</th>
                                    <th className="py-3 px-4 font-medium text-slate-600 text-right">Prix Total Offre</th>
                                    <th className="py-3 px-4 font-medium text-slate-600 text-right">Écart</th>
                                    <th className="py-3 px-4 font-medium text-slate-600 text-center">Statut</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {referenceData.items.filter(refItem => {
                                    const currentFilter = itemFilters[offer.id] || 'all';
                                    if (currentFilter === 'all') return true;
                                    
                                    const offerItem = offer.items.find(i => i.id === refItem.id || (i.designation && refItem.designation && i.designation.toLowerCase() === refItem.designation.toLowerCase()));
                                    if (!offerItem) return currentFilter === 'normal'; // Missing items show up in normal or all
                                    
                                    const refTotal = (Number(refItem.quantity) || 0) * (Number(refItem.unitPrice) || 0);
                                    if (refTotal === 0) return true;
                                    
                                    const ecartPct = ((Number(offerItem.totalPrice) || 0) - refTotal) / refTotal;
                                    const isTravaux = marketType === 'travaux';
                                    const lowThreshold = isTravaux ? -0.20 : -0.25;
                                    
                                    if (currentFilter === 'high') return ecartPct > 0.20;
                                    if (currentFilter === 'low') return ecartPct < lowThreshold;
                                    if (currentFilter === 'normal') return ecartPct >= lowThreshold && ecartPct <= 0.20;
                                    
                                    return true;
                                  }).map(refItem => {
                                    const offerItem = offer.items.find(i => i.id === refItem.id || (i.designation && refItem.designation && i.designation.toLowerCase() === refItem.designation.toLowerCase()));
                                    const errors = offerItem ? offer.itemErrors[offerItem.id] : ['Manquant'];
                                    const hasError = errors && errors.length > 0;
                                    
                                    const refTotal = (Number(refItem.quantity) || 0) * (Number(refItem.unitPrice) || 0);
                                    let ecartPct = 0;
                                    let ecartFormatted = '-';
                                    let itemStatus = '-';
                                    let statusColor = 'text-slate-500';
                                    let statusBg = 'bg-slate-100';

                                    if (offerItem && refTotal > 0) {
                                      ecartPct = ((Number(offerItem.totalPrice) || 0) - refTotal) / refTotal;
                                      ecartFormatted = formatPercentage(ecartPct);
                                      
                                      const isTravaux = marketType === 'travaux';
                                      const lowThreshold = isTravaux ? -0.20 : -0.25;
                                      
                                      if (ecartPct > 0.20) {
                                        itemStatus = 'Excessif';
                                        statusColor = 'text-red-700';
                                        statusBg = 'bg-red-100';
                                      } else if (ecartPct < lowThreshold) {
                                        itemStatus = 'Anormalement bas';
                                        statusColor = 'text-amber-700';
                                        statusBg = 'bg-amber-100';
                                      } else {
                                        itemStatus = 'Normal';
                                        statusColor = 'text-emerald-700';
                                        statusBg = 'bg-emerald-100';
                                      }
                                    }

                                    return (
                                      <tr key={refItem.id} className={hasError ? "bg-red-50/50" : "hover:bg-slate-50 transition-colors"}>
                                        <td className="py-3 px-4">{refItem.id}</td>
                                        <td className="py-3 px-4 truncate max-w-[250px]" title={refItem.designation}>{refItem.designation}</td>
                                        <td className="py-3 px-4 text-slate-500">{refItem.unit || '-'}</td>
                                        <td className="py-3 px-4 text-right">{refItem.quantity}</td>
                                        <td className="py-3 px-4 text-right text-slate-500">{formatCurrency(refItem.unitPrice)}</td>
                                        <td className="py-3 px-4 text-right font-medium">{offerItem ? formatCurrency(offerItem.unitPrice) : '-'}</td>
                                        <td className="py-3 px-4 text-right font-medium text-slate-900">{offerItem ? formatCurrency(offerItem.totalPrice) : '-'}</td>
                                        <td className="py-3 px-4 text-right font-medium">
                                          {offerItem && (
                                            <span className={ecartPct > 0 ? 'text-red-600' : ecartPct < 0 ? 'text-emerald-600' : 'text-slate-600'}>
                                              {ecartPct > 0 ? '+' : ''}{ecartFormatted}
                                            </span>
                                          )}
                                        </td>
                                        <td className="py-3 px-4 text-center">
                                          <div className="flex flex-col items-center gap-1.5">
                                            {offerItem && (
                                              <span className={cn("text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider", statusBg, statusColor)}>
                                                {itemStatus}
                                              </span>
                                            )}
                                            {hasError ? (
                                              <span className="inline-flex items-center justify-center gap-1 text-red-600 font-bold text-xs bg-red-100 px-2 py-1 rounded" title={errors.join(', ')}>
                                                ❌ {errors[0]}
                                              </span>
                                            ) : (
                                              <span className="text-emerald-600 text-xs">✅</span>
                                            )}
                                          </div>
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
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
                        <span>🏆</span> Attributaire Pressenti (Moins-disant)
                      </div>
                      <h2 className="text-2xl font-bold text-slate-900 mb-1">
                        {offers.find(o => o.isWinner)?.competitorName}
                      </h2>
                      <p className="text-slate-600 font-medium mb-3">
                        Montant de l'offre : <span className="text-slate-900 font-bold">{formatCurrency(offers.find(o => o.isWinner)?.totalTTC || 0)}</span>
                      </p>
                      <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-emerald-50 text-emerald-700 rounded-lg text-sm font-medium border border-emerald-100">
                        Offre conforme la moins disante
                      </div>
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
          </div>

        </div>
      </main>
    </div>
  );
}
