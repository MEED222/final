export async function callGroq(apiKey: string, prompt: string, onProgress?: (msg: string) => void) {
  if (!apiKey) {
    throw new Error("Clé API Groq manquante.");
  }

  onProgress?.('Analyse par IA Groq en cours...');

  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: "llama3-70b-8192",
      messages: [{ role: "user", content: prompt }],
      temperature: 0.1,
      response_format: { type: "json_object" }
    })
  });

  if (!response.ok) {
    const err = await response.json();
    throw new Error(`Erreur API Groq: ${err.error?.message || response.statusText}`);
  }

  const data = await response.json();
  try {
    return JSON.parse(data.choices[0].message.content);
  } catch (e) {
    throw new Error("La réponse de l'IA n'est pas un JSON valide.");
  }
}

export function buildReferencePrompt(text: string) {
  return `Extrais les données de ce bordereau de prix estimatif marocain au format JSON strict.
Le JSON doit respecter cette structure exacte:
{
  "items": [
    {
      "id": "string (ex: 1.1)",
      "designation": "string",
      "unit": "string",
      "quantity": number,
      "unitPrice": number,
      "totalPrice": number
    }
  ],
  "totalHT": number,
  "tvaRate": number (ex: 0.2 pour 20%),
  "totalTTC": number
}
Texte à analyser (limité aux 8000 premiers caractères):
${text.substring(0, 8000)}`;
}

export function buildOfferPrompt(text: string) {
  return `Analyse cette offre financière concurrente au format JSON strict.
Le JSON doit respecter cette structure exacte:
{
  "competitorName": "string (Nom de l'entreprise)",
  "items": [
    {
      "id": "string (ex: 1.1)",
      "designation": "string",
      "unit": "string",
      "quantity": number,
      "unitPrice": number,
      "totalPrice": number
    }
  ],
  "totalHT": number,
  "tvaRate": number (ex: 0.2 pour 20%),
  "totalTTC": number
}
Texte à analyser (limité aux 8000 premiers caractères):
${text.substring(0, 8000)}`;
}
