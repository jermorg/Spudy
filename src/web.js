const express = require("express");
const axios = require("axios");
const crypto = require("crypto");
const path = require("path");
const db = require("./db");
const { startBot, getBotStatus } = require("./bot");
const { sendToDiscord } = require("./discord");

const app = express();
const PORT = process.env.WEB_PORT || 4000;
const webDir = path.join(__dirname, "..", "web");

app.use(express.json());
app.use(express.static(webDir));

function checkToken(req, res, next) {
    if (req.path.startsWith("/api/") || req.path.includes(".")) {
        return next();
    }

    const hasToken = Boolean(db.getBotToken());
    const isSetupPage = req.path === "/setup";

    if (!hasToken && !isSetupPage) return res.redirect("/setup");
    if (hasToken && isSetupPage) return res.redirect("/");
    return next();
}

app.get("/", checkToken, (req, res) =>
    res.sendFile(path.join(webDir, "dashboard.html")),
);
app.get("/settings", checkToken, (req, res) =>
    res.sendFile(path.join(webDir, "settings.html")),
);
app.get("/setup", checkToken, (req, res) =>
    res.sendFile(path.join(webDir, "setup.html")),
);

app.get("/api/config", (req, res) => {
    try {
        res.json({ ...db.getConfig(), bot: getBotStatus() });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get("/api/dashboard/logs", (req, res) => {
    try {
        const limit = parseInt(req.query.limit, 10) || 50;
        res.json(db.getLogs(limit));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete("/api/dashboard/logs", (req, res) => {
    try {
        db.clearLogs();
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get("/api/webhooks", (req, res) => {
    try {
        res.json(db.getWebhooks());
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post("/api/webhooks", (req, res) => {
    const { url, name } = req.body;
    if (!url) return res.status(400).json({ error: "URL is required" });

    const key = crypto.randomBytes(4).toString("hex");
    try {
        db.addWebhook(key, url.trim(), name?.trim() || null);
        res.json({ success: true, key, message: `Webhook '${key}' created.` });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

function logSystemError({ webhookName, payloadPreview, errorMessage }) {
    db.addLog({
        telegramId: "web",
        username: "Web UI",
        msgType: "SYSTEM",
        payloadPreview: payloadPreview || "",
        webhookName: webhookName || "Web UI",
        status: false,
        errorMessage,
    });
}

app.post("/api/webhooks/:key/test", async (req, res) => {
    const { webhooks, webhookNames } = db.getConfig();
    const webhookUrl = webhooks[req.params.key];
    if (!webhookUrl) return res.status(404).json({ error: "Webhook not found" });

    try {
        await sendToDiscord(
            webhookUrl,
            { content: "✅ **Spudy:** webhook tested!" },
            { username: "Spudy" },
        );
        res.json({ success: true });
    } catch (err) {
        logSystemError({
            webhookName: webhookNames[req.params.key] || req.params.key,
            payloadPreview: "Test webhook",
            errorMessage: err.message,
        });
        res.status(400).json({ error: err.message });
    }
});

app.delete("/api/webhooks/:key", (req, res) => {
    try {
        db.deleteWebhook(req.params.key);
        res.json({
            success: true,
            message: `Webhook '${req.params.key}' deleted.`,
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get("/api/settings", (req, res) => {
    try {
        res.json(db.getSettings());
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put("/api/settings", (req, res) => {
    try {
        db.updateSettings(req.body);
        res.json({ success: true, message: "Global settings updated." });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put("/api/settings/token", async (req, res) => {
    const token = req.body?.bot_token?.trim();
    if (!token) {
        return res.status(400).json({ error: "Bot token is required" });
    }

    try {
        const { data } = await axios.get(
            `https://api.telegram.org/bot${token}/getMe`,
            {
                timeout: 7000,
                validateStatus: (status) => status < 500,
            },
        );

        if (!data?.ok) {
            const errorMessage = data?.description || "Invalid Telegram bot token";
            logSystemError({
                webhookName: "Telegram Bot",
                payloadPreview: "Token validation",
                errorMessage,
            });
            return res.status(400).json({ error: errorMessage });
        }

        if (!db.updateBotToken(token)) {
            const errorMessage = "Settings row not found";
            logSystemError({
                webhookName: "Telegram Bot",
                payloadPreview: "Token save",
                errorMessage,
            });
            return res.status(404).json({ error: errorMessage });
        }

        const botStatus = await startBot();
        res.json({ success: true, bot: botStatus });
    } catch (err) {
        const errorMessage = `Telegram API error: ${err.message}`;
        logSystemError({
            webhookName: "Telegram Bot",
            payloadPreview: "Token validation",
            errorMessage,
        });
        res.status(400).json({ error: errorMessage });
    }
});

app.post("/api/settings/cobalt/test", async (req, res) => {
    const rawUrl = (req.body?.cobalt_url || db.getCobaltUrl() || "")
        .trim()
        .replace(/\/+$/, "");
    if (!rawUrl) {
        return res.status(400).json({ error: "Cobalt URL is required" });
    }

    try {
        new URL(rawUrl);
    } catch {
        logSystemError({
            webhookName: "Cobalt API",
            payloadPreview: "Cobalt connection test",
            errorMessage: "Invalid URL format",
        });
        return res.status(400).json({ error: "Invalid URL format" });
    }

    const startedAt = Date.now();
    try {
        const response = await axios.get(rawUrl, {
            timeout: 5000,
            validateStatus: (status) => status < 500,
        });
        const latency = Date.now() - startedAt;
        const version =
            response.data?.cobalt?.version || response.data?.version || null;

        res.json({ success: true, version, latency });
    } catch (err) {
        const errorMessage = `Connection failed: ${err.code || err.message}`;
        logSystemError({
            webhookName: "Cobalt API",
            payloadPreview: "Cobalt connection test",
            errorMessage,
        });
        res.status(400).json({ error: errorMessage });
    }
});

app.put("/api/settings/cobalt", (req, res) => {
    const cobaltUrl = req.body?.cobalt_url?.trim();
    if (!cobaltUrl) {
        return res.status(400).json({ error: "Cobalt URL is required" });
    }

    try {
        new URL(cobaltUrl);
    } catch {
        logSystemError({
            webhookName: "Cobalt API",
            payloadPreview: "Cobalt URL save",
            errorMessage: "Invalid URL format",
        });
        return res.status(400).json({ error: "Invalid URL format" });
    }

    try {
        if (!db.updateCobaltUrl(cobaltUrl)) {
            return res.status(404).json({ error: "Settings row not found" });
        }
        res.json({ success: true, message: "Cobalt API URL updated." });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post("/api/users", (req, res) => {
    const { user_id, webhook_key } = req.body;
    if (!user_id || !webhook_key) {
        return res
            .status(400)
            .json({ error: "user_id and webhook_key are required" });
    }

    try {
        db.addUserRule(user_id, webhook_key);
        res.json({
            success: true,
            message: `User ${user_id} granted access to ${webhook_key}`,
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete("/api/users/:userId/:webhookKey", (req, res) => {
    try {
        db.removeUserRule(req.params.userId, req.params.webhookKey);
        res.json({ success: true, message: "Access removed." });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete("/api/users/:userId", (req, res) => {
    const { userId } = req.params;
    if (userId.toLowerCase() === "all" || userId === "0") {
        return res.status(400).json({ error: "Cannot delete global rule" });
    }

    try {
        db.removeUser(userId);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

function startWeb() {
    app.listen(PORT, () => {
        console.log(`[API] Server running on port ${PORT}`);
    });
}

module.exports = { startWeb };