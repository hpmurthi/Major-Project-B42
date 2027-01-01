/**
 * Optional Live Gemini Backend Handler for GovNavigator AI Assistant.
 * - If process.env.GEMINI_API_KEY is NOT set, returns { ok: true, fallback: true }
 *   so the frontend seamlessly uses its fast, scheme-grounded local AI engine with zero errors.
 * - If GEMINI_API_KEY IS set, calls Google Gemini (gemini-2.0-flash) grounded strictly in the scheme data.
 */
export async function handleAssistantRequest({ question, scheme, userProfile, liveData, history }) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || !question || typeof question !== 'string') {
        return { ok: true, fallback: true };
    }

    const schemeContext = JSON.stringify({
        name: scheme?.name,
        category: scheme?.category,
        ministry: scheme?.ministry,
        description: scheme?.description,
        benefits: scheme?.benefits,
        eligibility: scheme?.eligibility,
        requiredDocuments: scheme?.requiredDocuments,
        applicationSteps: scheme?.applicationSteps,
        applicationMode: scheme?.applicationMode,
        officialLink: scheme?.officialLink,
        deadline: scheme?.deadline,
        lastUpdated: scheme?.lastUpdated,
        liveHelplines: liveData?.helplines || [],
        liveAnnouncements: liveData?.announcements || []
    }, null, 2);

    const profileContext = userProfile
        ? JSON.stringify({
            age: userProfile.age,
            gender: userProfile.gender,
            occupation: userProfile.occupation,
            income: userProfile.income,
            location: userProfile.location,
            district: userProfile.district,
            area: userProfile.area,
            caste: userProfile.caste,
            disabled: userProfile.disabled
        })
        : 'Not provided yet';

    const systemInstruction = `You are GovNavigator AI, a helpful, accurate, ChatGPT/Gemini-style assistant helping an Indian citizen understand and apply for a specific government welfare scheme.
Rules:
1. Ground every scheme-specific fact strictly in the Scheme Data JSON below. Never invent fake amounts, deadlines, URLs, or phone numbers.
2. When asked "am I eligible?", compare the User Profile against the Scheme Eligibility criteria line by line with ✅ / ❌.
3. Give clear, concise, well-structured answers using short bullet points or numbered steps and **bold** labels.
4. Answer in the same language the user writes in (English, Kannada, or Hindi).
5. If a detail is missing from the JSON, say so clearly and point the user to the official link.

Scheme Data:
${schemeContext}

User Profile:
${profileContext}`;

    const contents = [];
    if (Array.isArray(history)) {
        for (const msg of history.slice(-6)) {
            if (!msg || !msg.content) continue;
            contents.push({
                role: msg.role === 'assistant' ? 'model' : 'user',
                parts: [{ text: String(msg.content) }]
            });
        }
    }
    if (contents.length === 0 || contents[contents.length - 1].parts[0].text !== question) {
        contents.push({ role: 'user', parts: [{ text: question }] });
    }

    try {
        const model = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const resp = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                system_instruction: { parts: [{ text: systemInstruction }] },
                contents,
                generationConfig: { temperature: 0.3, maxOutputTokens: 600 }
            })
        });

        if (!resp.ok) {
            return { ok: true, fallback: true };
        }
        const data = await resp.json();
        const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (!reply) {
            return { ok: true, fallback: true };
        }
        return { ok: true, fallback: false, reply, source: 'Gemini AI' };
    } catch (_) {
        return { ok: true, fallback: true };
    }
}

