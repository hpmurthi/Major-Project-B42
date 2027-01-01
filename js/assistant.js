/**
 * GovNavigator AI - Context-Aware Scheme & Form Assistant
 * Generates precise, structured, ChatGPT/Gemini-style answers grounded in:
 *  - The selected scheme's exact eligibility, benefits, documents, steps, deadline, ministry & official link
 *  - The citizen's profile (age, gender, income, occupation, caste, state/district, area, disability)
 *  - Live-scraped portal data (helplines, announcements, domain)
 *  - Multi-turn conversation memory (follow-ups like "tell me more", "explain step 2", etc.)
 */

const DOC_GUIDANCE = {
    aadhaar: 'Keep your original Aadhaar card and ensure your active mobile number is linked to it for e-KYC / OTP verification. If you need an update, visit your nearest Aadhaar Seva Kendra or Post Office.',
    income: 'Obtain a valid Income Certificate from your local Tehsildar / Nadakacheri / e-District portal (usually valid for 1 year). Keep both PDF and photocopy ready.',
    caste: 'SC/ST/OBC Caste Certificate must be issued by the competent Revenue authority (Tehsildar / Sub-Divisional Magistrate). Ensure the spelling of your name matches Aadhaar.',
    bank: 'Use an active, Aadhaar-seeded bank account passbook (showing Account Number, IFSC code, and account holder name) so Direct Benefit Transfer (DBT) succeeds without rejection.',
    passbook: 'Bring a clear copy of the first page of your bank passbook showing your Name, Account Number, Branch, and IFSC code.',
    photo: 'Carry 2–4 recent passport-size colour photographs (plain light background). For online uploads, keep a scanned JPG/PNG usually between 20 KB and 100 KB.',
    marksheet: 'Keep clear PDF/JPG scans of previous academic marksheets. Check that board name, roll number, and percentage are clearly visible.',
    admission: 'College/school bonafide certificate, fee receipt, or admission letter stamped by the institution head.',
    bonafide: 'A signed and stamped Bonafide Certificate from your school/college principal confirming current enrolment.',
    land: 'Latest land ownership record (RTC / Pahani / Khata / Khasra / 7/12 extract) from your state revenue portal or local Patwari / Village Accountant.',
    ration: 'Active Ration Card (BPL/APL/AAY) matching family member details on Aadhaar.',
    pan: 'Valid PAN card with name and date of birth matching Aadhaar.',
    disability: 'UDID Card or Disability Certificate issued by a government medical board (usually 40%+ benchmark disability).',
    domicile: 'Residence / Domicile Certificate issued by Tehsildar or state e-District portal.',
    birth: 'Official Birth Certificate issued by Municipal Corporation / Gram Panchayat.'
};

export function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/** Format lightweight markdown (**bold**, bullet lines, numbered lines, links) to safe HTML */
export function formatAssistantMarkdown(text) {
    const escaped = escapeHtml(text);
    const lines = escaped.split('\n');
    const out = [];
    let inUl = false;
    let inOl = false;

    const closeLists = () => {
        if (inUl) { out.push('</ul>'); inUl = false; }
        if (inOl) { out.push('</ol>'); inOl = false; }
    };

    const inlineFormat = (s) =>
        s
            .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
            .replace(/`([^`]+)`/g, '<code>$1</code>')
            .replace(/(https?:\/\/[^\s<]+)/g, (url) => {
                const clean = url.replace(/[.,;)]+$/, '');
                const tail = url.slice(clean.length);
                return `<a href="${clean}" target="_blank" rel="noopener noreferrer" class="fa-link">${clean}</a>${tail}`;
            });

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) {
            closeLists();
            continue;
        }
        const ulMatch = line.match(/^[-•*]\s+(.+)/);
        const olMatch = line.match(/^(\d+)[.)]\s+(.+)/);
        if (ulMatch) {
            if (inOl) { out.push('</ol>'); inOl = false; }
            if (!inUl) { out.push('<ul class="fa-list">'); inUl = true; }
            out.push(`<li>${inlineFormat(ulMatch[1])}</li>`);
        } else if (olMatch) {
            if (inUl) { out.push('</ul>'); inUl = false; }
            if (!inOl) { out.push('<ol class="fa-list">'); inOl = true; }
            out.push(`<li>${inlineFormat(olMatch[2])}</li>`);
        } else {
            closeLists();
            out.push(`<p class="fa-p">${inlineFormat(line)}</p>`);
        }
    }
    closeLists();
    return out.join('');
}

function formatINR(amount) {
    if (amount === undefined || amount === null || Number.isNaN(Number(amount))) return 'Not specified';
    return '₹' + Number(amount).toLocaleString('en-IN');
}

function getTargetFacility(scheme) {
    const mLower = (scheme.applicationMode || '').toLowerCase();
    const stepsStr = (scheme.applicationSteps || []).join(' ').toLowerCase();
    if (mLower.includes('bank') || stepsStr.includes('bank')) return 'authorized bank branch';
    if (mLower.includes('panchayat') || stepsStr.includes('panchayat')) return 'Gram Panchayat office';
    if (mLower.includes('csc') || stepsStr.includes('csc')) return 'Common Service Centre (CSC)';
    if (mLower.includes('post') || stepsStr.includes('post office')) return 'Post Office';
    if (stepsStr.includes('anganwadi')) return 'Anganwadi Centre';
    return 'designated government facilitation office / CSC';
}

function evaluateEligibility(scheme, profile) {
    const elig = scheme.eligibility || {};
    const checks = [];

    if (elig.minAge !== undefined || elig.maxAge !== undefined) {
        const min = elig.minAge ?? 0;
        const max = elig.maxAge ?? 125;
        if (profile && profile.age !== undefined) {
            const ok = profile.age >= min && profile.age <= max;
            checks.push(`${ok ? '✅' : '❌'} **Age:** Required ${min}–${max} yrs (Your profile: ${profile.age} yrs)`);
        } else {
            checks.push(`• **Age:** ${min}–${max} years`);
        }
    }

    if (elig.gender && elig.gender.length > 0) {
        if (profile && profile.gender) {
            const ok = elig.gender.includes(profile.gender);
            checks.push(`${ok ? '✅' : '❌'} **Gender:** ${elig.gender.join(', ')} (You: ${profile.gender})`);
        } else {
            checks.push(`• **Gender:** ${elig.gender.join(', ')}`);
        }
    }

    if (elig.maxIncome) {
        if (profile && profile.income !== undefined) {
            const ok = profile.income <= elig.maxIncome;
            checks.push(`${ok ? '✅' : '❌'} **Annual Income:** Up to ${formatINR(elig.maxIncome)} (You: ${formatINR(profile.income)})`);
        } else {
            checks.push(`• **Annual Income:** Up to ${formatINR(elig.maxIncome)}`);
        }
    }

    if (elig.location) {
        if (elig.location === 'Central') {
            checks.push(`✅ **Location:** Pan-India (Central Government scheme)`);
        } else if (profile && profile.location) {
            const ok = elig.location.toLowerCase() === profile.location.toLowerCase();
            checks.push(`${ok ? '✅' : '❌'} **State:** ${elig.location} only (You: ${profile.location})`);
        } else {
            checks.push(`• **State:** ${elig.location}`);
        }
    }

    if (elig.occupation && elig.occupation.length > 0) {
        const isAll = elig.occupation.some(o => ['all', 'any', 'other'].includes(o.toLowerCase()));
        if (profile && profile.occupation) {
            const secondary = profile.nlpResult?.secondaryRoles || [];
            const candidates = [profile.occupation, ...secondary].map(r => r.toLowerCase());
            const ok = isAll || elig.occupation.some(o =>
                candidates.includes(o.toLowerCase()) ||
                candidates.some(c => c.includes(o.toLowerCase()) || o.toLowerCase().includes(c))
            );
            checks.push(`${ok ? '✅' : '❌'} **Occupation:** ${elig.occupation.join(', ')} (You: ${profile.occupation})`);
        } else {
            checks.push(`• **Occupation:** ${elig.occupation.join(', ')}`);
        }
    }

    if (elig.caste && elig.caste.length > 0) {
        if (profile && profile.caste) {
            const ok = elig.caste.includes(profile.caste);
            checks.push(`${ok ? '✅' : '❌'} **Category / Caste:** ${elig.caste.join(', ')} (You: ${profile.caste})`);
        } else {
            checks.push(`• **Category / Caste:** ${elig.caste.join(', ')}`);
        }
    }

    if (elig.area && elig.area.length > 0) {
        if (profile && profile.area) {
            const ok = elig.area.includes(profile.area);
            checks.push(`${ok ? '✅' : '❌'} **Area:** ${elig.area.join(', ')} (You: ${profile.area})`);
        } else {
            checks.push(`• **Area:** ${elig.area.join(', ')}`);
        }
    }

    if (elig.disabledOnly) {
        if (profile && profile.disabled !== undefined) {
            const ok = profile.disabled !== 'No';
            checks.push(`${ok ? '✅' : '❌'} **Disability Status:** Required (PwD / Divyangjan)`);
        } else {
            checks.push(`• **Disability Status:** Persons with disabilities only`);
        }
    }

    return checks;
}

function getDetailedDocTip(queryLower, docs) {
    const tips = [];
    for (const [key, tip] of Object.entries(DOC_GUIDANCE)) {
        if (queryLower.includes(key)) {
            tips.push(`- **${key.charAt(0).toUpperCase() + key.slice(1)}:** ${tip}`);
        }
    }
    if (tips.length === 0) {
        docs.forEach(d => {
            const dl = d.toLowerCase();
            for (const [key, tip] of Object.entries(DOC_GUIDANCE)) {
                if (dl.includes(key) && tips.length < 3) {
                    tips.push(`- **${d}:** ${tip}`);
                    break;
                }
            }
        });
    }
    return tips;
}

/** Keyword-overlap sentence retriever over all fields of the selected scheme */
function findRelevantSchemeSnippets(query, scheme) {
    const stopWords = new Set(['the', 'and', 'for', 'with', 'this', 'that', 'what', 'how', 'when', 'where', 'who', 'can', 'will', 'are', 'you', 'your', 'about', 'from', 'have', 'has', 'does', 'did', 'tell', 'give', 'need', 'get', 'want', 'scheme', 'form', 'please', 'pls', 'help', 'explain', 'more', 'info', 'details', 'also', 'into', 'than', 'then', 'there', 'their']);
    const tokens = query.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length >= 3 && !stopWords.has(w));
    if (tokens.length === 0) return [];

    const pool = [
        { label: 'Overview', text: scheme.description || '' },
        ...(scheme.benefits || []).map(b => ({ label: 'Benefit', text: b })),
        ...(scheme.applicationSteps || []).map((s, i) => ({ label: `Step ${i + 1}`, text: s })),
        ...(scheme.requiredDocuments || []).map(d => ({ label: 'Required Document', text: d }))
    ];

    return pool
        .map(item => {
            const lower = item.text.toLowerCase();
            let score = 0;
            for (const t of tokens) {
                if (lower.includes(t)) score += t.length >= 5 ? 2 : 1;
            }
            return { ...item, score };
        })
        .filter(item => item.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3);
}

/**
 * Create a per-scheme assistant session with conversation memory.
 */
export function createSchemeAssistant({ scheme, userProfile, getLiveData }) {
    const history = [];
    let lastTopic = null;

    const docs = scheme.requiredDocuments && scheme.requiredDocuments.length > 0
        ? scheme.requiredDocuments
        : ['Aadhaar Card', 'Income Certificate', 'Passport Size Photograph'];
    const steps = scheme.applicationSteps && scheme.applicationSteps.length > 0
        ? scheme.applicationSteps
        : ['Visit the official portal or nearest facilitation center', 'Fill out the application form accurately', 'Upload/attach required documents and submit'];
    const benefits = scheme.benefits && scheme.benefits.length > 0
        ? scheme.benefits
        : [scheme.description || 'Financial and welfare support as per government guidelines'];
    const mode = scheme.applicationMode || 'Online';
    const facility = getTargetFacility(scheme);

    const buildLocalReply = (rawQuery) => {
        const q = rawQuery.trim();
        const lower = q.toLowerCase();
        const live = (typeof getLiveData === 'function' ? getLiveData() : null) || {};
        const helplines = live.helplines || [];
        const announcements = live.announcements || [];
        const elig = scheme.eligibility || {};

        // 1. Follow-up intent ("tell me more", "what next", "elaborate", "details")
        if (/^(tell me more|more details|more|elaborate|explain more|what next|continue|next step|next)$/i.test(q)) {
            if (lastTopic === 'steps') {
                return `Here are the practical tips to finish **${scheme.name}** smoothly without errors:\n- Double-check your **name, DOB, and bank account number** match your Aadhaar card exactly.\n- Keep scanned documents under **200 KB** (PDF/JPG) before starting online.\n- Save the **Acknowledgement / Application Reference Number** right after submission so you can track status later.\n- If anything is unclear, visit your nearest **${facility}** with originals and photocopies.`;
            }
            if (lastTopic === 'docs') {
                const tips = getDetailedDocTip('', docs);
                return tips.length > 0
                    ? `Here is how to prepare the documents for **${scheme.name}**:\n${tips.join('\n')}\n- Always carry **both originals and self-attested photocopies** for verification.`
                    : `Make sure every document for **${scheme.name}** is valid, clearly scanned, and has the exact same name spelling as your Aadhaar card.`;
            }
            if (lastTopic === 'eligibility') {
                return `If you meet every criterion above for **${scheme.name}**, your next move is to check the **Required Documents** (${docs.length} items) and apply via **${mode}** mode.\n- Ask **"documents needed"** for preparation tips, or **"how to apply"** for the exact step-by-step flow.`;
            }
            return `Here is a quick summary of **${scheme.name}**:\n- **Ministry:** ${scheme.ministry || 'Government Department'}\n- **Mode:** ${mode}\n- **Key Benefit:** ${benefits[0]}\n- **Documents Needed:** ${docs.slice(0, 4).join(', ')}${docs.length > 4 ? ` (+${docs.length - 4} more)` : ''}\n- **Official Portal:** ${scheme.officialLink || 'Check scheme details above'}\n\nAsk me about **"eligibility"**, **"documents"**, **"step 1"**, **"fees"**, or **"deadline"** for exact guidance.`;
        }

        // 2. Greetings / identity / thanks
        if (/^(hi|hello|hey|namaste|namaskara|good morning|good afternoon|good evening|hlo|yo)\b/.test(lower) && q.split(/\s+/).length <= 5) {
            return `Hello! I'm your **GovNavigator AI Assistant** for **${scheme.name}**.\n\nI can answer specific questions about this scheme accurately:\n- **Am I eligible?** (checks your profile against exact criteria)\n- **Documents needed** & how to get them\n- **Step-by-step application guide** (or explain a specific step)\n- **Benefits, deadlines, fees & official link**\n- **How to fix mistakes, track status, or contact helplines**\n\nWhat would you like help with?`;
        }
        if (/^(who are you|what are you|what can you do|help me)\??$/.test(lower.trim())) {
            return `I'm the **GovNavigator AI Assistant** grounded directly in the official data for **${scheme.name}** (${scheme.category || 'Government Scheme'}).\n\nTry asking:\n- *"Am I eligible for this scheme?"*\n- *"What documents do I need and how do I get them?"*\n- *"Explain step 1"* or *"How do I apply?"*\n- *"What is the last date or fee?"*\n- *"What benefit amount will I get?"*`;
        }
        if (/\b(thank you|thanks|thx|awesome|great|dhanyavad|dhanyavaad)\b/.test(lower)) {
            return `You're welcome! Wishing you a smooth application for **${scheme.name}**. Feel free to ask anytime if you get stuck on a form field, document, or portal step.`;
        }
        if (/\b(bye|goodbye|see you|exit|close)\b/.test(lower)) {
            return `Good luck with your application for **${scheme.name}**! Remember to save your **acknowledgement / reference number** after submitting.`;
        }

        // 3. Specific step question (e.g. "explain step 2", "what is step 3")
        const stepNumMatch = lower.match(/\bstep\s*(\d+)\b/);
        if (stepNumMatch) {
            const idx = parseInt(stepNumMatch[1], 10) - 1;
            lastTopic = 'steps';
            if (idx >= 0 && idx < steps.length) {
                const s = steps[idx];
                let tip = 'Read every field carefully before proceeding to the next screen, and save a screenshot or PDF of confirmation.';
                if (/register|sign up|login|otp|portal|account/i.test(s)) {
                    tip = 'Keep your Aadhaar-linked mobile number handy for OTP verification and write down your login ID/password safely.';
                } else if (/upload|document|attach|scan/i.test(s)) {
                    tip = `Ensure clear PDF/JPG scans (usually 20–200 KB) of: **${docs.slice(0, 3).join(', ')}**.`;
                } else if (/bank|dbt|account|passbook/i.test(s)) {
                    tip = 'Double-check your 11-character IFSC code and account number. Use an Aadhaar-seeded account so payouts are not delayed.';
                } else if (/submit|verify|print|acknowledg/i.test(s)) {
                    tip = 'Verify all details one last time before clicking Submit, then immediately download/note your **Reference / Application ID**.';
                } else if (/visit|center|csc|office|bank|panchayat/i.test(s)) {
                    tip = `Bring **original documents + photocopies** when visiting the **${facility}**.`;
                }
                return `**Step ${idx + 1} of ${steps.length} for ${scheme.name}:**\n"${s}"\n\n**How to complete it smoothly:**\n- ${tip}\n- ${idx + 1 < steps.length ? `Next comes **Step ${idx + 2}:** ${steps[idx + 1]}` : 'This is the final submission step — keep your confirmation slip safe!'}`;
            }
            return `**${scheme.name}** has **${steps.length} application steps** (Step 1 to Step ${steps.length}). Ask about any number in that range, or ask **"how to apply"** to see all of them.`;
        }

        // 4. Specific eligibility sub-questions
        if (/\b(age|old|young|years|age limit)\b/.test(lower) && !/\b(average|page|stage|image|message|percentage)\b/.test(lower)) {
            lastTopic = 'eligibility';
            const min = elig.minAge ?? 0;
            const max = elig.maxAge ?? 125;
            const status = userProfile?.age !== undefined
                ? (userProfile.age >= min && userProfile.age <= max
                    ? `✅ Your age (**${userProfile.age} yrs**) meets this limit.`
                    : `❌ Your age (**${userProfile.age} yrs**) is outside the required range.`)
                : '';
            return `**Age Eligibility for ${scheme.name}:**\n- Required age range: **${min} to ${max} years**\n${status ? `- ${status}\n` : ''}\nTip: Age is verified from your **Aadhaar / Birth Certificate / SSLC marksheet** during approval.`;
        }

        if (/\b(income|salary|earning|lakh|income limit|bpl|poor|rich|annual income)\b/.test(lower)) {
            lastTopic = 'eligibility';
            if (elig.maxIncome) {
                const status = userProfile?.income !== undefined
                    ? (userProfile.income <= elig.maxIncome
                        ? `✅ Your annual family income (**${formatINR(userProfile.income)}**) is within the limit.`
                        : `❌ Your annual family income (**${formatINR(userProfile.income)}**) exceeds the limit.`)
                    : '';
                return `**Income Limit for ${scheme.name}:**\n- Maximum annual household income: **${formatINR(elig.maxIncome)}**\n${status ? `- ${status}\n` : ''}- You will typically need an **Income Certificate** issued by your Tehsildar / e-District portal to prove this.`;
            }
            return `**Income Limit for ${scheme.name}:**\n- There is **no strict maximum income ceiling** listed for this scheme in our dataset. Confirm any priority quotas on the official portal: ${scheme.officialLink || 'listed above'}.`;
        }

        if (/\b(caste|category|sc|st|obc|general|minority|ews|reservation)\b/.test(lower)) {
            lastTopic = 'eligibility';
            const allowed = elig.caste && elig.caste.length > 0 ? elig.caste.join(', ') : 'All categories';
            const status = userProfile?.caste && elig.caste?.length
                ? (elig.caste.includes(userProfile.caste) ? `✅ Your category (**${userProfile.caste}**) is eligible.` : `❌ Your category (**${userProfile.caste}**) is not in the listed eligible categories.`)
                : '';
            return `**Category / Caste Eligibility for ${scheme.name}:**\n- Eligible categories: **${allowed}**\n${status ? `- ${status}\n` : ''}- If applying under SC/ST/OBC/EWS quota, attach a valid **Caste / Community Certificate** issued by your Revenue department.`;
        }

        if (/\b(gender|male|female|women|woman|men|girl|boy|transgender|lady)\b/.test(lower)) {
            lastTopic = 'eligibility';
            const allowed = elig.gender?.length ? elig.gender.join(', ') : 'All genders';
            const status = userProfile?.gender && elig.gender?.length
                ? (elig.gender.includes(userProfile.gender) ? `✅ Your profile (**${userProfile.gender}**) matches.` : `❌ Restricted to: **${allowed}**.`)
                : '';
            return `**Gender Eligibility for ${scheme.name}:**\n- Open to: **${allowed}**\n${status ? `- ${status}` : ''}`;
        }

        if (/\b(state|karnataka|india|central|domicile|location|district|rural|urban|area|city|village)\b/.test(lower) && !/\b(where|center|centre|map|nearest|office|csc)\b/.test(lower)) {
            lastTopic = 'eligibility';
            const loc = elig.location === 'Central' ? 'Pan-India (Central Government scheme — all states & UTs)' : `${elig.location} residents only`;
            const area = elig.area?.length ? elig.area.join(' & ') : 'Rural & Urban';
            return `**Location Eligibility for ${scheme.name}:**\n- Jurisdiction: **${loc}**\n- Area allowed: **${area}**${userProfile?.location ? `\n- Your profile: **${userProfile.district ? `${userProfile.district}, ` : ''}${userProfile.location}** (${userProfile.area || 'Not specified'})` : ''}`;
        }

        if (/\b(disability|disabled|pwd|handicap|divyang|udid)\b/.test(lower)) {
            lastTopic = 'eligibility';
            return elig.disabledOnly
                ? `**Disability Requirement for ${scheme.name}:**\n- This scheme is **exclusively for Persons with Disabilities (Divyangjan)**.\n- Keep your **UDID Card / Medical Board Disability Certificate** ready during application.`
                : `**Disability Requirement for ${scheme.name}:**\n- Not restricted to persons with disabilities — **eligible citizens across all abilities can apply**.`;
        }

        // 5. Full Eligibility check ("am i eligible", "who can apply", "qualify", "criteria", "eligible")
        if (/\b(eligib|qualify|who can apply|criteria|requirement|can i apply|am i)\b/.test(lower)) {
            lastTopic = 'eligibility';
            const checks = evaluateEligibility(scheme, userProfile);
            return `**Eligibility Check for ${scheme.name}:**\n${checks.join('\n')}\n\n${scheme.matchScore ? `- Your **GovNav Compatibility Score:** **${scheme.matchScore}%** (${scheme.highlightReason || 'Matches criteria'})` : ''}\nNote: Final approval is always verified by the concerned government department using your original certificates.`;
        }

        // 6. Benefits / money / subsidy / loan / amount
        if (/\b(benefit|money|amount|how much|subsidy|rupee|loan|scholarship|grant|pension|payout|fund|reward|free|price|pay|get)\b/.test(lower) && !/\b(fee|charge|cost to apply|application fee)\b/.test(lower)) {
            lastTopic = 'benefits';
            return `**Key Benefits of ${scheme.name}:**\n${benefits.map(b => `- ${b}`).join('\n')}\n\n${scheme.ministry ? `- **Offered by:** ${scheme.ministry}` : ''}\n- Most cash benefits are sent directly via **DBT (Direct Benefit Transfer)** to an Aadhaar-linked bank account.`;
        }

        // 7. Fees / cost to apply
        if (/\b(fee|fees|charge|charges|cost|paid|free to apply|bribe|agent)\b/.test(lower)) {
            return `**Application Fees for ${scheme.name}:**\n- Applying directly on official government portals (**${mode}** mode) is typically **free of cost** (₹0).\n- If you visit a **Common Service Centre (CSC)** or private cyber café, a small nominal service charge may apply for printing/scanning.\n- **Safety Tip:** Never pay unofficial agents or middlemen, and never share your OTP/UPI PIN to "approve" a scheme.`;
        }

        // 8. Documents / certificates / proof / upload / photocopy / xerox / specific doc names
        if (/\b(document|documents|doc|docs|certificate|proof|paper|checklist|upload|xerox|photocopy|aadhaar|aadhar|pan|passbook|marksheet|ration|income|caste|photo|admission|bonafide|land|rtc|domicile|udid)\b/.test(lower)) {
            lastTopic = 'docs';
            const tips = getDetailedDocTip(lower, docs);
            return `**Documents Required for ${scheme.name}:**\n${docs.map(d => `- **${d}**`).join('\n')}\n${tips.length > 0 ? `\n**Helpful Tips:**\n${tips.join('\n')}\n` : ''}\n- **Format Tip:** For online uploads, scan clearly in PDF/JPG (usually 20 KB–200 KB). For offline submission, carry originals + self-attested photocopies.`;
        }

        // 9. Deadline / last date / processing time / when / how long / approval time
        if (/\b(deadline|last date|due date|when|expire|closing|how long|days|processing|approval time|status|track|duration)\b/.test(lower)) {
            const deadlineLine = scheme.deadline
                ? `- **Listed Deadline:** **${scheme.deadline}** (always verify live dates on the official portal)`
                : `- **Deadline:** Many Central/State welfare schemes accept applications **year-round** or in seasonal windows. Verify the current window on the official portal.`;
            return `**Timeline & Status Tracking for ${scheme.name}:**\n${deadlineLine}\n- **Processing Time:** Usually **2–6 weeks** after document verification, depending on district/ministry workload.\n- **How to Track:** Save your **Application / Reference ID** after submission and check *"Track Application Status"* on ${scheme.officialLink || 'the official portal'}.`;
        }

        // 10. Official link / portal / website / URL
        if (/\b(link|url|website|portal|site|where to apply online|apply link|official)\b/.test(lower)) {
            return `**Official Portal for ${scheme.name}:**\n- **Link:** ${scheme.officialLink || 'Not listed — check the scheme card above.'}\n- **Application Mode:** ${mode}\n- **Safety Check:** Always verify the domain ends with **.gov.in**, **.nic.in**, or the ministry's official site before entering Aadhaar or bank details.`;
        }

        // 11. Offline location / where to go / nearest center / map
        if (/\b(where|map|center|centre|office|nearest|location|offline|csc|panchayat|bank branch|post office|go to|submit physically)\b/.test(lower)) {
            const isPhysical = /offline|both|csc|bank|panchayat|post/i.test(mode);
            const userPlace = [userProfile?.district, userProfile?.location].filter(Boolean).join(', ');
            return isPhysical
                ? `**Where to Apply for ${scheme.name} (${mode} Mode):**\n- Visit your nearest **${facility}**${userPlace ? ` in **${userPlace}**` : ''}.\n- Click the **"Locate Nearest Center to Apply"** button below to open an interactive map.\n- Carry all **${docs.length} required documents** (originals + photocopies).`
                : `**How to Apply for ${scheme.name}:**\n- This scheme is **${mode}** — you don't need to visit a government office physically!\n- You can submit directly on: ${scheme.officialLink || 'the official portal button below'}.\n- If you need help scanning or uploading, a nearby **Common Service Centre (CSC)** can assist you.`;
        }

        // 12. How to apply / steps / fill form / procedure / process / form fields
        if (/\b(apply|step|steps|procedure|process|how to|fill|form|submit|register|registration|sign|signature|thumb|block letter|capital|ink|mistake|edit|correction|reject|rejection|otp|password|login)\b/.test(lower)) {
            lastTopic = 'steps';
            if (/\b(mistake|edit|correction|wrong|typo|reject|rejection)\b/.test(lower)) {
                return `**Fixing Mistakes or Avoiding Rejection (${scheme.name}):**\n- **Name / DOB mismatch:** Ensure spellings match your **Aadhaar** card exactly.\n- **Bank rejection:** Use an **active Aadhaar-seeded bank account** (verify IFSC code carefully).\n- **Unclear scans:** Re-scan blurry documents in good lighting within the allowed file size.\n- **Already submitted?** Look for an *"Edit / Correction Window"* or *"Withdraw & Re-apply"* option using your Reference ID on the portal.`;
            }
            if (/\b(sign|signature|thumb|ink|block|capital|blank|n\/a)\b/.test(lower)) {
                return `**Form-Filling Best Practices (${scheme.name}):**\n- For **paper forms:** Write neatly in **BLOCK (capital) letters** using black or blue ballpoint pen. Write **N/A** for fields that don't apply.\n- **Signature / Thumbprint:** Either a consistent signature or a clear **left-hand thumb impression** (attested if required) is valid.\n- Leave office-use sections blank and sign only inside the designated box.`;
            }
            if (/\b(otp|password|login|register|signup|captcha)\b/.test(lower)) {
                return `**Portal Login & OTP Help (${scheme.name}):**\n- **OTP not arriving?** Confirm your mobile number is linked to Aadhaar, wait 60 seconds, toggle airplane mode briefly, and try **Resend OTP**.\n- **Registration password:** Use 8+ characters with uppercase, lowercase, number, and a symbol (e.g., \`Name@2026\`).\n- **Security:** Official portals never ask for your ATM PIN, CVV, or UPI PIN.`;
            }
            return `**Step-by-Step Application Guide for ${scheme.name} (${mode}):**\n${steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n\n- **Official Link:** ${scheme.officialLink || 'Use the Apply button below'}\n- Ask **"explain step 1"** (or any step number) if you want detailed help on a specific step!`;
        }

        // 13. Helpline / contact / complaint / grievance / support
        if (/\b(helpline|contact|phone|number|call|email|complaint|grievance|support|helpdesk|toll)\b/.test(lower)) {
            const liveLine = helplines.length > 0
                ? `- **Live Extracted Helpline(s):** **${helplines.join(' | ')}**\n`
                : '';
            return `**Support & Helpline for ${scheme.name}:**\n${liveLine}- **National Grievance Portal:** https://pgportal.gov.in (CPGRAMS)\n- **Official Scheme Portal:** ${scheme.officialLink || 'Check scheme page above'}\n- Keep your **Application Reference ID** and registered mobile number ready when raising a query.`;
        }

        // 14. Announcements / latest news / updates
        if (/\b(latest|news|update|announcement|notification|new|recent|revision)\b/.test(lower)) {
            if (announcements.length > 0) {
                return `**Latest Live Announcements for ${scheme.name}:**\n${announcements.slice(0, 4).map(a => `- ${a}`).join('\n')}`;
            }
            return `**Updates for ${scheme.name}:**\n- **Last updated in GovNav:** ${scheme.lastUpdated || 'Verified record'}\n- No new announcement ticker was extracted from the portal right now. Check the official site for live circulars: ${scheme.officialLink || 'above'}.`;
        }

        // 15. Summary / explain simply / overview / what is this scheme
        if (/\b(what is|summary|summarize|overview|simple|explain|about|meaning|purpose|ministry)\b/.test(lower)) {
            lastTopic = 'overview';
            return `**${scheme.name}** — *${scheme.category || 'Government Welfare Scheme'}*\n\n${scheme.description || ''}\n\n- **Ministry / Dept:** ${scheme.ministry || 'Government of India / State Department'}\n- **Top Benefit:** ${benefits[0]}\n- **Mode:** ${mode}\n- **Documents:** ${docs.slice(0, 4).join(', ')}${docs.length > 4 ? ` (+${docs.length - 4} more)` : ''}\n- **Official Link:** ${scheme.officialLink || 'Listed below'}`;
        }

        // 16. Keyword-overlap fallback directly grounded in THIS scheme's content
        const snippets = findRelevantSchemeSnippets(q, scheme);
        if (snippets.length > 0) {
            return `Based on the official details for **${scheme.name}**, here is what matches **"${q}"**:\n${snippets.map(s => `- **${s.label}:** ${s.text}`).join('\n')}\n\nWould you like me to explain **eligibility**, **required documents**, or the **step-by-step application process**?`;
        }

        // 17. Smart helpful fallback tailored to THIS scheme (never the generic help-desk line!)
        return `I checked the official records for **${scheme.name}** (${scheme.category || 'Welfare Scheme'}), and I don't have an exact entry specifically for **"${q}"**.\n\nHere is what I *can* answer precisely right now:\n- **Am I eligible?** *(Age ${elig.minAge ?? 0}–${elig.maxAge ?? 125}, ${elig.location || 'India'}, ${elig.maxIncome ? `up to ${formatINR(elig.maxIncome)}` : 'no fixed income cap'})*\n- **Benefits:** *${benefits[0]}*\n- **Documents needed:** *${docs.length} items including ${docs.slice(0, 2).join(' & ')}*\n- **How to apply:** *${steps.length} steps via ${mode} mode*\n- **Official portal:** ${scheme.officialLink || 'See Apply button below'}`;
    };

    const ask = async (userMessage) => {
        history.push({ role: 'user', content: userMessage });

        // Try live Gemini endpoint first ONLY if backend has GEMINI_API_KEY configured
        try {
            const res = await fetch('/api/assistant', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    question: userMessage,
                    scheme,
                    userProfile,
                    liveData: (typeof getLiveData === 'function' ? getLiveData() : null) || {},
                    history: history.slice(-8)
                })
            });
            if (res.ok) {
                const data = await res.json();
                if (data && data.ok && !data.fallback && data.reply) {
                    history.push({ role: 'assistant', content: data.reply });
                    return { text: data.reply, source: data.source || 'Gemini AI' };
                }
            }
        } catch (_) {
            // Silently fall back to local scheme-grounded AI engine
        }

        const reply = buildLocalReply(userMessage);
        history.push({ role: 'assistant', content: reply });
        return { text: reply, source: 'GovNav AI' };
    };

    return {
        ask,
        suggestions: [
            'Am I eligible?',
            'Documents needed',
            'How to apply?',
            'Benefits & amount',
            steps.length > 0 ? 'Explain step 1' : 'Official link',
            'Deadline & fees'
        ]
    };
}

