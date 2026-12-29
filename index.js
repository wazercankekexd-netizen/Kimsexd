const express = require("express");
const axios = require("axios");
const multer = require("multer");
const FormData = require("form-data");
const path = require("path");
const fs = require("fs");

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// --- DOSYA VE VERİ TABANI YAPISI ---
const DATA_DIR = process.env.DATA_PATH ? process.env.DATA_PATH : "./";
const DATA_FILE = path.join(DATA_DIR, "bot_system_data.json");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const PORT = process.env.PORT || 3000;

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
app.use("/uploads", express.static(UPLOAD_DIR));

const upload = multer({
    storage: multer.diskStorage({
        destination: (_, __, cb) => cb(null, UPLOAD_DIR),
        filename: (_, file, cb) => {
            const ext = path.extname(file.originalname || ".jpg") || ".jpg";
            cb(null, `photo_${Date.now()}${ext}`);
        }
    }),
    limits: { fileSize: 10 * 1024 * 1024 }
});

// Otomatik URL Keşif Değişkeni
let DETECTED_RENDER_URL = process.env.RENDER_EXTERNAL_URL || null;

const defaultData = {
    tokens: [],
    messages: ["İlk Örnek Mesaj Satırı"],
    config: { chatId: "", delay: 10 },
    photoFile: ""
};

function loadData() {
    try {
        if (!fs.existsSync(DATA_FILE)) {
            saveData(defaultData);
            return JSON.parse(JSON.stringify(defaultData));
        }
        const parsed = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
        return {
            tokens: Array.isArray(parsed.tokens) ? parsed.tokens : [],
            messages: Array.isArray(parsed.messages) ? parsed.messages : [],
            config: {
                chatId: parsed.config?.chatId || "",
                delay: Math.max(2, parseInt(parsed.config?.delay, 10) || 10)
            },
            photoFile: typeof parsed.photoFile === "string" ? parsed.photoFile : ""
        };
    } catch (e) {
        return JSON.parse(JSON.stringify(defaultData));
    }
}

function saveData(data) {
    try {
        const tmpFile = `${DATA_FILE}.tmp`;
        fs.writeFileSync(tmpFile, JSON.stringify(data, null, 4));
        fs.renameSync(tmpFile, DATA_FILE);
    } catch (e) {
        console.log("[Kayıt Hatası]:", e.message);
    }
}

loadData();

let isEngineRunning = false;
let isCycleRunning = false;
let messageIndex = 0;
let loopTimeoutInstance = null;

function normalizeToken(raw) {
    return String(raw || "").replace(/^bot/i, "").trim();
}

function resolveBaseUrl(req) {
    if (process.env.RENDER_EXTERNAL_URL) {
        return process.env.RENDER_EXTERNAL_URL.replace(/\/+$/, "");
    }
    const host = req.get("x-forwarded-host") || req.get("host");
    if (!host || host.includes("localhost") || host.startsWith("127.0.0.1")) {
        return DETECTED_RENDER_URL;
    }
    const proto = String(req.get("x-forwarded-proto") || req.protocol || "https")
        .split(",")[0]
        .trim();
    return `${proto}://${host}`;
}

function escapeHtml(str) {
    return String(str || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

// --- SAĞLIK KONTROLÜ (RENDER UYANIK TUTMA) ---
app.get("/health", (req, res) => {
    const resolved = resolveBaseUrl(req);
    if (resolved && resolved !== DETECTED_RENDER_URL) {
        DETECTED_RENDER_URL = resolved;
    }
    res.status(200).json({ ok: true, running: isEngineRunning, url: DETECTED_RENDER_URL });
});

// --- ARAYÜZ MOTORU ---
app.get("/", (req, res) => {
    const resolved = resolveBaseUrl(req);
    if (resolved && resolved !== DETECTED_RENDER_URL) {
        DETECTED_RENDER_URL = resolved;
        console.log(`[Keşif] Render dış adresi otomatik yakalandı: ${DETECTED_RENDER_URL}`);
    }

    const data = loadData();
    const photoExists = data.photoFile && fs.existsSync(path.join(UPLOAD_DIR, data.photoFile));

    res.send(`
    <!DOCTYPE html>
    <html lang="tr">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Siberpunk Bot Kontrol Paneli v2.1</title>
        <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/dist/css/bootstrap.min.css" rel="stylesheet">
        <style>
            body {
                background: radial-gradient(circle at top, #141519, #0b0c10);
                color: #c5a880;
                font-family: 'Courier New', Courier, monospace;
                font-weight: bold;
            }
            .cyber-card {
                background: rgba(20, 24, 33, 0.85);
                border: 2px solid #00ffcc;
                box-shadow: 0 0 15px rgba(0, 255, 204, 0.3);
                margin-bottom: 25px;
                padding: 20px;
            }
            .cyber-header {
                color: #00ffcc;
                text-shadow: 0 0 10px rgba(0, 255, 204, 0.6);
                border-bottom: 2px dashed #00ffcc;
                padding-bottom: 10px;
                margin-bottom: 20px;
                text-transform: uppercase;
            }
            .cyber-input {
                background: #1a1c23 !important;
                border: 1px solid #ff007f !important;
                color: #ff007f !important;
                border-radius: 0px !important;
            }
            .cyber-btn-neon {
                background: transparent;
                border: 2px solid #ff007f;
                color: #ff007f;
                border-radius: 0px;
                font-weight: 900;
                text-shadow: 0 0 5px #ff007f;
                box-shadow: 0 0 10px rgba(255, 0, 127, 0.2);
                transition: all 0.3s;
            }
            .cyber-btn-neon:hover {
                background: #ff007f;
                color: #fff;
                box-shadow: 0 0 20px #ff007f;
            }
            .cyber-btn-green {
                border: 2px solid #00ffcc;
                color: #00ffcc;
                text-shadow: 0 0 5px #00ffcc;
            }
            .cyber-btn-green:hover {
                background: #00ffcc;
                color: #000;
                box-shadow: 0 0 20px #00ffcc;
            }
            .status-indicator {
                font-size: 1.2rem;
                letter-spacing: 2px;
                animation: blink 1.5s infinite;
            }
            @keyframes blink {
                0% { opacity: 0.3; }
                50% { opacity: 1; }
                100% { opacity: 0.3; }
            }
            table { border-color: #00ffcc !important; }
            th { color: #00ffcc !important; text-transform: uppercase; }
            td { color: #ffffff !important; background: rgba(0,0,0,0.2) !important; }
            .photo-thumb {
                max-width: 140px;
                max-height: 140px;
                border: 2px solid #00ffcc;
                object-fit: cover;
            }
        </style>
    </head>
    <body>
        <div class="container my-5">
            <div class="text-center mb-5">
                <h1 style="color: #ff007f; text-shadow: 0 0 15px #ff007f; font-size: 3rem; font-weight: 900;">⚡ TELEGRAM MULTI-BOT ENGiNE ⚡</h1>
                <div class="status-indicator mt-3 ${isEngineRunning ? 'text-success' : 'text-danger'}">
                    == STATUS: ${isEngineRunning ? 'ONLINE (DÖNGÜ AKTİF)' : 'OFFLINE (BEKLEMEDE)'} ==
                </div>
                <div class="text-muted mt-2" style="font-size:0.8rem;">Otomatik Algılanan Sistem URL: ${escapeHtml(DETECTED_RENDER_URL || 'Yükleniyor...')} | Ping: 5sn</div>
                <div class="mt-3">
                    <a href="/engine/toggle" class="btn ${isEngineRunning ? 'cyber-btn-neon' : 'cyber-btn-neon cyber-btn-green'} px-5 btn-lg">
                        ${isEngineRunning ? '⚠️ MOTORU DURDUR' : '🚀 MOTORU ÇALIŞTIR'}
                    </a>
                </div>
            </div>

            <div class="row">
                <div class="col-lg-6">
                    <div class="cyber-card">
                        <div class="cyber-header">🔑 1. BOT TOKEN HAVUZU (SINIRSIZ)</div>
                        <form action="/tokens/add" method="POST" class="mb-4">
                            <label class="form-label text-white">Yeni Bot Token Ekle:</label>
                            <div class="input-group">
                                <input type="text" name="token" class="form-control cyber-input" placeholder="123456789:ABCdefGhI..." required>
                                <button class="btn cyber-btn-neon" type="submit">+ EKLE</button>
                            </div>
                        </form>
                        <h5 class="text-info mt-3">Sistemdeki Aktif Havuz (${data.tokens.length} Bot)</h5>
                        <div style="max-height: 250px; overflow-y: auto;">
                            <table class="table table-bordered align-middle">
                                <thead><tr><th>Sıra</th><th>Bot Token</th><th>Aksiyon</th></tr></thead>
                                <tbody>
                                    ${data.tokens.map((t, idx) => `
                                        <tr>
                                            <td>${idx + 1}</td>
                                            <td style="font-size: 0.85rem;">${escapeHtml(t.substring(0, 15))}...</td>
                                            <td><a href="/tokens/delete/${idx}" class="text-danger fw-bold" style="text-decoration: none;">[SİL]</a></td>
                                        </tr>
                                    `).join("")}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    <div class="cyber-card">
                        <div class="cyber-header">🖼️ FOTOĞRAF EKİ (MESAJLA BİRLİKTE)</div>
                        <form action="/photo/upload" method="POST" enctype="multipart/form-data" class="mb-3">
                            <input type="file" name="photo" accept="image/*" class="form-control cyber-input mb-2" required>
                            <button type="submit" class="btn cyber-btn-neon cyber-btn-green w-100">FOTOĞRAFI KAYDET</button>
                        </form>
                        ${photoExists ? `
                            <div class="d-flex align-items-center gap-3">
                                <img src="/uploads/${encodeURIComponent(data.photoFile)}" class="photo-thumb" alt="Fotoğraf">
                                <div>
                                    <div class="text-info small mb-2">Aktif: ${escapeHtml(data.photoFile)}</div>
                                    <a href="/photo/remove" class="btn btn-sm btn-danger">FOTOĞRAFI KALDIR</a>
                                </div>
                            </div>
                        ` : `<div class="text-muted small">Fotoğraf ekli değil (sadece metin gönderilir).</div>`}
                    </div>
                </div>

                <div class="col-lg-6">
                    <div class="cyber-card">
                        <div class="cyber-header">⚙️ 2. HIZ & HEDEF AYARLARI</div>
                        <form action="/config/save" method="POST" class="row g-3">
                            <div class="col-md-7">
                                <label class="form-label text-white">Target Chat ID</label>
                                <input type="text" name="chatId" class="form-control cyber-input" placeholder="-100xxxx" value="${escapeHtml(data.config.chatId || "")}" required>
                            </div>
                            <div class="col-md-5">
                                <label class="form-label text-white">Hız (Saniye)</label>
                                <input type="number" name="delay" class="form-control cyber-input" min="2" value="${data.config.delay || 10}" required>
                            </div>
                            <div class="col-12">
                                <button type="submit" class="btn cyber-btn-neon cyber-btn-green w-100">AYARLARI KAYDET</button>
                            </div>
                        </form>
                    </div>

                    <div class="cyber-card">
                        <div class="cyber-header">💬 3. HER SATIR BİR MESAJ HAVUZU</div>
                        <form action="/messages/add" method="POST" class="mb-4">
                            <input type="text" name="message" class="form-control cyber-input mb-2" placeholder="Mesaj metnini gir..." required>
                            <button type="submit" class="btn cyber-btn-neon w-100">TABLOYA GÖNDER</button>
                        </form>
                        <h5 class="text-info">Kayıtlı Mesaj Havuzu Tablosu</h5>
                        <div style="max-height: 250px; overflow-y: auto;">
                            <table class="table table-bordered table-striped">
                                <thead><tr><th>Satır No</th><th>Mesaj İçeriği</th><th>İşlem</th></tr></thead>
                                <tbody>
                                    ${data.messages.map((m, idx) => `
                                        <tr>
                                            <td class="fw-bold text-info">#${idx + 1}</td>
                                            <td class="text-start text-white">${escapeHtml(m)}</td>
                                            <td><a href="/messages/delete/${idx}" class="text-danger font-weight-bold" style="text-decoration:none;">[X]</a></td>
                                        </tr>
                                    `).join("")}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </body>
    </html>
    `);
});

// --- API TRAFİK YÖNETİMLERİ ---
app.post("/tokens/add", (req, res) => {
    const token = normalizeToken(req.body.token);
    const data = loadData();
    if (token && !data.tokens.includes(token)) {
        data.tokens.push(token);
        saveData(data);
    }
    res.redirect("/");
});

app.get("/tokens/delete/:index", (req, res) => {
    const data = loadData();
    const idx = parseInt(req.params.index, 10);
    if (idx >= 0 && idx < data.tokens.length) {
        data.tokens.splice(idx, 1);
        saveData(data);
    }
    res.redirect("/");
});

app.post("/config/save", (req, res) => {
    const { chatId, delay } = req.body;
    const data = loadData();
    data.config.chatId = String(chatId || "").trim();
    data.config.delay = Math.max(2, parseInt(delay, 10) || 10);
    saveData(data);
    if (isEngineRunning) {
        stopEngine();
        startEngine();
    }
    res.redirect("/");
});

app.post("/photo/upload", (req, res) => {
    upload.single("photo")(req, res, (err) => {
        if (err || !req.file) return res.redirect("/");
        const data = loadData();
        if (data.photoFile) {
            const oldPath = path.join(UPLOAD_DIR, data.photoFile);
            if (fs.existsSync(oldPath)) {
                try { fs.unlinkSync(oldPath); } catch (_) {}
            }
        }
        data.photoFile = req.file.filename;
        saveData(data);
        res.redirect("/");
    });
});

app.get("/photo/remove", (req, res) => {
    const data = loadData();
    if (data.photoFile) {
        const oldPath = path.join(UPLOAD_DIR, data.photoFile);
        if (fs.existsSync(oldPath)) {
            try { fs.unlinkSync(oldPath); } catch (_) {}
        }
        data.photoFile = "";
        saveData(data);
    }
    res.redirect("/");
});

app.post("/messages/add", (req, res) => {
    const message = String(req.body.message || "").trim();
    const data = loadData();
    if (message) {
        data.messages.push(message);
        saveData(data);
    }
    res.redirect("/");
});

app.get("/messages/delete/:index", (req, res) => {
    const data = loadData();
    const idx = parseInt(req.params.index, 10);
    if (idx >= 0 && idx < data.messages.length) {
        data.messages.splice(idx, 1);
        saveData(data);
    }
    res.redirect("/");
});

app.get("/engine/toggle", (req, res) => {
    if (isEngineRunning) {
        stopEngine();
    } else {
        startEngine();
    }
    res.redirect("/");
});
async function sendToTelegram(token, chatId, message, photoPath) {
    const cleanToken = normalizeToken(token);
    const baseUrl = `https://api.telegram.org/bot${cleanToken}`;

    if (photoPath && fs.existsSync(photoPath)) {
        await axios.post(
            `${baseUrl}/sendChatAction`,
            { chat_id: chatId, action: "upload_photo" },
            { timeout: 10000 }
        ).catch(() => {});

        await new Promise((r) => setTimeout(r, 1200));

        const form = new FormData();
        form.append("chat_id", String(chatId));
        if (message) {
            form.append("caption", String(message).slice(0, 1024));
        }
        form.append("photo", fs.createReadStream(photoPath));

        await axios.post(`${baseUrl}/sendPhoto`, form, {
            headers: form.getHeaders(),
            maxBodyLength: Infinity,
            maxContentLength: Infinity,
            timeout: 25000
        });
        return;
    }

    await axios.post(
        `${baseUrl}/sendChatAction`,
        { chat_id: chatId, action: "typing" },
        { timeout: 10000 }
    ).catch(() => {});

    await new Promise((r) => setTimeout(r, 2000));

    await axios.post(
        `${baseUrl}/sendMessage`,
        { chat_id: chatId, text: message },
        { timeout: 15000 }
    );
}

// --- BOT MOTORU VE YAZIYOR EFEKTİ ---
function startEngine() {
    const data = loadData();
    if (isEngineRunning || data.tokens.length === 0 || data.messages.length === 0 || !data.config.chatId) return;

    isEngineRunning = true;

    const runCycle = async () => {
        if (!isEngineRunning || isCycleRunning) return;
        isCycleRunning = true;

        let nextDelayMs = 10000;
        try {
            const freshData = loadData();
            nextDelayMs = Math.max(2, parseInt(freshData.config.delay, 10) || 10) * 1000;

            if (freshData.tokens.length === 0 || freshData.messages.length === 0 || !freshData.config.chatId) {
                return;
            }

            const currentMessage = freshData.messages[messageIndex % freshData.messages.length];
            const photoPath = freshData.photoFile ? path.join(UPLOAD_DIR, freshData.photoFile) : "";

            for (const token of freshData.tokens) {
                if (!isEngineRunning) break;
                try {
                    await sendToTelegram(token, freshData.config.chatId, currentMessage, photoPath);
                } catch (err) {
                    const retryAfter = err?.response?.data?.parameters?.retry_after;
                    if (retryAfter) {
                        nextDelayMs = Math.max(nextDelayMs, (Number(retryAfter) + 1) * 1000);
                    }
                    console.log("[Gönderim Hatası]:", err?.response?.data?.description || err.message);
                }
            }

            messageIndex = (messageIndex + 1) % freshData.messages.length;
        } finally {
            isCycleRunning = false;
            if (isEngineRunning) {
                loopTimeoutInstance = setTimeout(runCycle, nextDelayMs);
            }
        }
    };
    runCycle();
}

function stopEngine() {
    isEngineRunning = false;
    if (loopTimeoutInstance) {
        clearTimeout(loopTimeoutInstance);
        loopTimeoutInstance = null;
    }
}

// --- AKILLI VE OTOMATİK PİNG MEKANİZMASI (HER 5 SANİYE) ---
let isPinging = false;
setInterval(async () => {
    if (isPinging) return;
    isPinging = true;
    try {
        const targetBase = DETECTED_RENDER_URL || `http://127.0.0.1:${PORT}`;
        const healthUrl = `${targetBase.replace(/\/+$/, "")}/health`;
        await axios.get(healthUrl, { timeout: 4000 });
        console.log(`[Kesintisiz Ping] Başarılı tetikleme: ${healthUrl}`);
    } catch (err) {
        console.log(`[Ping Hatası]:`, err.message);
    } finally {
        isPinging = false;
    }
}, 5000);

process.on("unhandledRejection", (err) => {
    console.log("[Unhandled Rejection]:", err?.message || err);
});

process.on("uncaughtException", (err) => {
    console.log("[Uncaught Exception]:", err?.message || err);
});

const server = app.listen(PORT, () => {
    console.log(`[Sistem] Sunucu kuruldu port: ${PORT}`);
    startEngine();
});

server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;
