import { GoogleGenAI } from "@google/genai";

export type AIProvider = 'openai' | 'groq' | 'gemini' | 'claude' | 'grok';

export const PROVIDERS = [
  { id: 'openai', name: 'OpenAI (ChatGPT)', placeholder: 'sk-proj-...', link: 'https://platform.openai.com/api-keys' },
  { id: 'groq', name: 'Groq (Llama 3)', placeholder: 'gsk_...', link: 'https://console.groq.com/keys' },
  { id: 'gemini', name: 'Google Gemini', placeholder: 'AIza...', link: 'https://aistudio.google.com/app/apikey' },
  { id: 'claude', name: 'Anthropic Claude', placeholder: 'sk-ant-...', link: 'https://console.anthropic.com/settings/keys' },
  { id: 'grok', name: 'xAI Grok', placeholder: 'xai-...', link: 'https://console.x.ai/' }
];

export async function callAI(provider: AIProvider, apiKey: string, prompt: string, onProgress?: (msg: string) => void, maxRetries = 3) {
  if (!apiKey) {
    throw new Error(`Clé API ${provider} manquante.`);
  }

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    onProgress?.(attempt > 1 ? `Tentative ${attempt}/${maxRetries}...` : `Analyse par l'IA (${provider}) en cours...`);

    try {
      if (provider === 'gemini') {
        const ai = new GoogleGenAI({ apiKey });
        const response = await ai.models.generateContent({
          model: "gemini-3-flash-preview",
          contents: prompt,
          config: {
            temperature: 0.1,
            responseMimeType: "application/json",
          }
        });
        
        if (!response.text) throw new Error("Réponse vide de Gemini");
        return JSON.parse(response.text);
      }

      if (provider === 'claude') {
        const response = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true',
            'content-type': 'application/json'
          },
          body: JSON.stringify({
            model: "claude-3-5-sonnet-20241022",
            max_tokens: 4000,
            temperature: 0.1,
            messages: [{ role: "user", content: prompt + "\n\nIMPORTANT: Réponds UNIQUEMENT avec le JSON, sans aucun texte autour." }]
          })
        });

        if (!response.ok) {
          const err = await response.json();
          throw new Error(err.error?.message || response.statusText);
        }

        const data = await response.json();
        const text = data.content[0].text;
        // Clean up markdown code blocks if present
        const cleaned = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
        return JSON.parse(cleaned);
      }

      // OpenAI, Groq, Grok use the same OpenAI-compatible API format
      let endpoint = '';
      let model = '';
      let maxTokens = 4000;

      if (provider === 'openai') {
        endpoint = 'https://api.openai.com/v1/chat/completions';
        model = 'gpt-4o-mini';
      } else if (provider === 'groq') {
        endpoint = 'https://api.groq.com/openai/v1/chat/completions';
        model = 'llama-3.1-8b-instant';
        maxTokens = 1500; // Groq TPM limit safety
      } else if (provider === 'grok') {
        endpoint = 'https://api.x.ai/v1/chat/completions';
        model = 'grok-2-latest';
      }

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: model,
          messages: [{ role: "user", content: prompt }],
          temperature: 0.1,
          max_tokens: maxTokens,
          response_format: { type: "json_object" }
        })
      });

      if (!response.ok) {
        const err = await response.json();
        const errMsg = err.error?.message || response.statusText;
        
        // Handle Rate Limit (429)
        if (response.status === 429 && attempt < maxRetries) {
          const match = errMsg.match(/try again in ([\d.]+)s/);
          let waitTime = match ? parseFloat(match[1]) * 1000 : 10000;
          waitTime += 1500; // Add 1.5s safety buffer
          
          onProgress?.(`Limite API (Trop de requêtes). Pause automatique de ${Math.round(waitTime/1000)}s...`);
          await new Promise(resolve => setTimeout(resolve, waitTime));
          continue; // Retry the loop
        }
        
        throw new Error(errMsg);
      }

      const data = await response.json();
      return JSON.parse(data.choices[0].message.content);

    } catch (e: any) {
      if (attempt === maxRetries) {
        throw new Error(`Erreur API ${provider}: ${e.message || 'Erreur inconnue'}`);
      }
      // If it's a JSON parse error, we might want to retry
      if (e instanceof SyntaxError) {
        onProgress?.(`Erreur de format JSON, nouvelle tentative...`);
        await new Promise(resolve => setTimeout(resolve, 2000));
        continue;
      }
      throw e; // Throw other errors immediately if not 429
    }
  }
}

export function buildReferencePrompt(text: string) {
  return `Extrais les données de ce bordereau de prix estimatif marocain au format JSON strict.
IMPORTANT : Ignore absolument les lignes de sous-totaux, de totaux ou de reports. N'extrais QUE les articles individuels qui possèdent une quantité et un prix unitaire.
TRÈS IMPORTANT : Assure-toi d'extraire TOUS les articles présents dans le document, du premier au dernier, sans en oublier un seul. Il est CRUCIAL de n'omettre aucun article, même s'il y en a beaucoup (ex: plus de 30 articles).
Le JSON doit respecter cette structure exacte:
{
  "items": [
    {
      "id": "string (ex: 1.1)",
      "designation": "string",
      "unit": "string",
      "quantity": number (utilise un point pour les décimales, pas de virgule, pas d'espace),
      "unitPrice": number (utilise un point pour les décimales, pas de virgule, pas d'espace),
      "totalPrice": number (utilise un point pour les décimales, pas de virgule, pas d'espace)
    }
  ],
  "totalHT": number (utilise un point pour les décimales),
  "tvaRate": number (ex: 0.2 pour 20%),
  "totalTTC": number (utilise un point pour les décimales)
}
Texte à analyser (limité aux 100000 premiers caractères):
${text.substring(0, 100000)}`;
}

export function buildOfferPrompt(text: string) {
  return `Analyse cette offre financière concurrente au format JSON strict.
IMPORTANT : Ignore absolument les lignes de sous-totaux, de totaux ou de reports. N'extrais QUE les articles individuels qui possèdent une quantité et un prix unitaire.
TRÈS IMPORTANT : Assure-toi d'extraire TOUS les articles présents dans le document, du premier au dernier, sans en oublier un seul. Il est CRUCIAL de n'omettre aucun article, même s'il y en a beaucoup (ex: plus de 30 articles).
Le JSON doit respecter cette structure exacte:
{
  "competitorName": "string (Nom de l'entreprise)",
  "items": [
    {
      "id": "string (ex: 1.1)",
      "designation": "string",
      "unit": "string",
      "quantity": number (utilise un point pour les décimales, pas de virgule, pas d'espace),
      "unitPrice": number (utilise un point pour les décimales, pas de virgule, pas d'espace),
      "totalPrice": number (utilise un point pour les décimales, pas de virgule, pas d'espace)
    }
  ],
  "totalHT": number (utilise un point pour les décimales),
  "tvaRate": number (ex: 0.2 pour 20%),
  "totalTTC": number (utilise un point pour les décimales)
}
Texte à analyser (limité aux 100000 premiers caractères):
${text.substring(0, 100000)}`;
}
