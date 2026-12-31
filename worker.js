const DEFAULT_TURSO_URL = "https://produtodevaro-auricleciorocha30-byte.aws-us-east-1.turso.io";
const DEFAULT_TURSO_TOKEN = "eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9.eyJhIjoicnciLCJpYXQiOjE3NzIxMzYwOTMsImlkIjoiMDE5YzliNzctZGMwMS03MmIwLWFmYWItYWRlOGY0MjM5YTBjIiwicmlkIjoiYTQyYjFmY2EtYjc0YS00MGMwLTk3M2QtODlmNmFlMTBkYzFiIn0.A7LAbG4yZ70-XPczvHXgaVUm2t_rJuTlsMpefd86FVprMb50rPZU5aICZdVvQvXpdnwOiav_nNMRCOOmi2cQDQ";
const ALLOWED_ADMIN_EMAILS = [
  "auricleciorocha30@gmail.com",
  "backup.loja.dev@gmail.com"
];
const FIREBASE_WEB_API_KEY = "AIzaSyC0E3-7uEHfW2CifXhknNoFvahfkSkXSbs";

let ecoBillingTableEnsured = false;
let masterMpCache = null;

function normalizeTursoUrl(rawUrl) {
  let u = String(rawUrl || "").trim();
  if (u.startsWith("libsql://")) {
    u = u.replace(/^libsql:\/\//, "https://");
  } else if (u && !u.startsWith("http://") && !u.startsWith("https://")) {
    u = "https://" + u;
  }
  return u.replace(/\/$/, "");
}

function getMainTursoCreds(env) {
  return {
    dbUrl: normalizeTursoUrl(env?.TURSO_DATABASE_URL || DEFAULT_TURSO_URL),
    dbToken: String(env?.TURSO_AUTH_TOKEN || DEFAULT_TURSO_TOKEN).trim(),
  };
}

async function queryTurso(dbUrl, dbToken, statements) {
  const resp = await fetch(dbUrl, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${dbToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      statements: statements.map((s) => ({
        q: s.q,
        params: (s.params || []).map((arg) => (typeof arg === "boolean" ? (arg ? 1 : 0) : arg)),
      })),
    }),
  });

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Turso HTTP Error ${resp.status}: ${text}`);
  }

  const json = await resp.json();
  if (!Array.isArray(json)) {
    throw new Error("Invalid response format from Turso");
  }

  return json.map((item) => {
    if (item?.error) {
      const msg = typeof item.error === "string" ? item.error : (item.error.message || JSON.stringify(item.error));
      throw new Error(msg);
    }
    const cols = item?.results?.columns;
    const rows = item?.results?.rows;
    if (!cols || !rows) return [];
    return rows.map((r) => {
      const obj = {};
      cols.forEach((col, i) => {
        obj[col] = r[i];
      });
      return obj;
    });
  });
}

async function ensureEcoBillingTable(dbUrl, dbToken) {
  if (ecoBillingTableEnsured) return;
  await queryTurso(dbUrl, dbToken, [
    {
      q: `CREATE TABLE IF NOT EXISTS ecosystem_billing_config (
        id TEXT PRIMARY KEY,
        isActive INTEGER DEFAULT 0,
        accessToken TEXT,
        publicKey TEXT,
        webhookSecret TEXT,
        updatedAt INTEGER
      )`
    }
  ]);
  ecoBillingTableEnsured = true;
}

function maskSecret(val) {
  if (!val) return "";
  if (val.length <= 10) return "••••••••";
  return `${val.slice(0, 8)}••••${val.slice(-4)}`;
}

async function verifyMasterAdmin(request, env) {
  try {
    const authHeader = request.headers.get("Authorization") || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const apiKey = env?.FIREBASE_API_KEY || FIREBASE_WEB_API_KEY;
    if (!token || !apiKey) return null;

    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: token }),
      }
    );
    if (!resp.ok) return null;
    const json = await resp.json();
    const user = json?.users?.[0];
    if (!user?.email || !user?.emailVerified) return null;
    if (!ALLOWED_ADMIN_EMAILS.includes(user.email)) return null;
    return { email: user.email };
  } catch {
    return null;
  }
}

async function getMasterMpConfig(dbUrl, dbToken) {
  if (masterMpCache && Date.now() < masterMpCache.expiresAt) {
    return masterMpCache.data;
  }
  await ensureEcoBillingTable(dbUrl, dbToken);
  let dbRow = null;
  try {
    const [rows] = await queryTurso(dbUrl, dbToken, [
      {
        q: "SELECT id, isActive, accessToken, publicKey, webhookSecret FROM ecosystem_billing_config WHERE id = ? LIMIT 1",
        params: ["master"],
      },
    ]);
    dbRow = rows?.[0] || null;
  } catch (e) {
    console.warn("[ECO BILLING] Could not read ecosystem_billing_config:", e);
  }

  const resolved = {
    isActive: dbRow ? Boolean(dbRow.isActive) : false,
    accessToken: String(dbRow?.accessToken || "").trim(),
    publicKey: String(dbRow?.publicKey || "").trim(),
    webhookSecret: String(dbRow?.webhookSecret || "").trim(),
  };
  masterMpCache = { expiresAt: Date.now() + 30000, data: resolved };
  return resolved;
}

function normalizeBillingConfig(billing) {
  const dueDayNum = Math.min(31, Math.max(1, Math.floor(Number(billing?.dueDay || 10))));
  const annualDiscount = Math.min(100, Math.max(0, Number(billing?.annualDiscountPercent || 0)));
  const monthlyFee = Math.max(0, Number(billing?.monthlyFee || 0));
  const billingCycle = billing?.billingCycle === "ANNUAL" ? "ANNUAL" : "MONTHLY";
  const paymentMethod =
    billing?.paymentMethod === "PIX" || billing?.paymentMethod === "LINK_CHECKOUT" || billing?.paymentMethod === "BOTH"
      ? billing.paymentMethod
      : "BOTH";

  return {
    isAutoBillingActive: Boolean(billing?.isAutoBillingActive),
    paymentMethod,
    monthlyFee,
    billingCycle,
    annualDiscountPercent: annualDiscount,
    dueDay: dueDayNum,
    nextDueAt: billing?.nextDueAt ? Number(billing.nextDueAt) : undefined,
    lastPaidAt: billing?.lastPaidAt ? Number(billing.lastPaidAt) : undefined,
    lastPaymentId: billing?.lastPaymentId ? String(billing.lastPaymentId) : undefined,
  };
}

function calculateBillingCharge(billing) {
  const norm = normalizeBillingConfig(billing);
  if (norm.billingCycle === "ANNUAL") {
    const grossAmount = Number((norm.monthlyFee * 12).toFixed(2));
    const discountAmount = Number((grossAmount * (norm.annualDiscountPercent / 100)).toFixed(2));
    const finalAmount = Number(Math.max(0, grossAmount - discountAmount).toFixed(2));
    return {
      monthlyFee: norm.monthlyFee,
      billingCycle: "ANNUAL",
      annualDiscountPercent: norm.annualDiscountPercent,
      grossAmount,
      discountAmount,
      finalAmount,
    };
  }
  return {
    monthlyFee: norm.monthlyFee,
    billingCycle: "MONTHLY",
    annualDiscountPercent: norm.annualDiscountPercent,
    grossAmount: norm.monthlyFee,
    discountAmount: 0,
    finalAmount: norm.monthlyFee,
  };
}

function clampDayInMonth(year, monthIndex, dueDay) {
  const lastDayOfMonth = new Date(year, monthIndex + 1, 0).getDate();
  const safeDay = Math.min(Math.max(1, Math.floor(dueDay)), lastDayOfMonth);
  return new Date(year, monthIndex, safeDay, 23, 59, 59, 999);
}

function computeNextDueAtAfterPayment(dueDay, billingCycle = "MONTHLY", currentNextDueAt, paidAt = Date.now()) {
  const anchorMs = currentNextDueAt && currentNextDueAt > paidAt ? currentNextDueAt : paidAt;
  const anchor = new Date(anchorMs);
  const monthsToAdd = billingCycle === "ANNUAL" ? 12 : 1;

  let next = clampDayInMonth(anchor.getFullYear(), anchor.getMonth() + monthsToAdd, dueDay);
  if (next.getTime() <= paidAt) {
    next = clampDayInMonth(next.getFullYear(), next.getMonth() + monthsToAdd, dueDay);
  }
  return next.getTime();
}

async function verifyAndConfirmEcosystemPayment(dbUrl, dbToken, rawPaymentId, expectedStoreId) {
  const paymentId = String(rawPaymentId || "").replace(/\D/g, "");
  if (!paymentId) return { approved: false, status: "invalid_id", message: "ID de pagamento inválido." };

  const mpConfig = await getMasterMpConfig(dbUrl, dbToken);
  if (!mpConfig.accessToken) {
    return { approved: false, status: "not_configured", message: "Mercado Pago do ecossistema não configurado." };
  }

  const mpResp = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: `Bearer ${mpConfig.accessToken}` },
  });
  if (!mpResp.ok) {
    return { approved: false, status: "mp_error", message: "Não foi possível consultar o pagamento no Mercado Pago." };
  }
  const payment = await mpResp.json();

  if (payment.status !== "approved") {
    return { approved: false, status: payment.status || "pending", message: "Pagamento ainda não aprovado." };
  }

  const extRef = String(payment.external_reference || "");
  if (!extRef.startsWith("eco_")) {
    return { approved: false, status: "not_ecosystem", message: "Referência de pagamento inválida." };
  }

  const refStoreId = payment.metadata?.store_id
    ? String(payment.metadata.store_id)
    : extRef.replace(/^eco_/, "").split("_")[0];

  if (!refStoreId || (expectedStoreId && refStoreId !== expectedStoreId)) {
    return { approved: false, status: "store_mismatch", message: "Pagamento não pertence a esta loja." };
  }

  const [storeRows] = await queryTurso(dbUrl, dbToken, [
    {
      q: "SELECT id, slug, name, logoUrl, bannerUrl, address, whatsapp, isActive, createdAt, settings FROM store_profiles WHERE id = ? LIMIT 1",
      params: [refStoreId],
    },
  ]);
  const storeRow = storeRows?.[0];
  if (!storeRow) {
    return { approved: false, status: "store_not_found", message: "Loja não encontrada." };
  }

  const parsedSettings =
    typeof storeRow.settings === "string"
      ? (() => { try { return JSON.parse(storeRow.settings); } catch { return {}; } })()
      : (storeRow.settings || {});

  const billing = normalizeBillingConfig(parsedSettings.billing);
  const charge = calculateBillingCharge(billing);

  if (charge.finalAmount > 0 && Number(payment.transaction_amount || 0) + 0.05 < charge.finalAmount) {
    return { approved: false, status: "amount_mismatch", message: "Valor pago inferior ao valor do plano." };
  }

  if (billing.lastPaymentId === paymentId) {
    return {
      approved: true,
      alreadyProcessed: true,
      status: "approved",
      store: { ...storeRow, isActive: Boolean(storeRow.isActive), settings: parsedSettings },
    };
  }

  const now = Date.now();
  const nextDueAt = computeNextDueAtAfterPayment(billing.dueDay, billing.billingCycle, billing.nextDueAt, now);
  const updatedSettings = {
    ...parsedSettings,
    billing: {
      ...billing,
      isAutoBillingActive: true,
      nextDueAt,
      lastPaidAt: now,
      lastPaymentId: paymentId,
    },
  };

  await queryTurso(dbUrl, dbToken, [
    {
      q: "UPDATE store_profiles SET isActive = 1, settings = ? WHERE id = ?",
      params: [JSON.stringify(updatedSettings), storeRow.id],
    },
  ]);

  const finalStore = { ...storeRow, isActive: true, settings: updatedSettings };
  return { approved: true, status: "approved", store: finalStore };
}

async function verifyMpWebhookSignature(secret, signatureHeader, requestId, resourceId) {
  try {
    const parts = signatureHeader.split(",");
    const tsPart = parts.find((p) => p.trim().startsWith("ts="));
    const v1Part = parts.find((p) => p.trim().startsWith("v1="));
    if (!tsPart || !v1Part || !requestId) return { ok: true };

    const ts = tsPart.split("=")[1]?.trim();
    const v1 = v1Part.split("=")[1]?.trim();
    const nowSec = Math.floor(Date.now() / 1000);
    if (!ts || Math.abs(nowSec - parseInt(ts, 10)) > 300) {
      return { ok: false, reason: "Signature expired" };
    }
    if (!resourceId || !v1) return { ok: true };

    const manifest = `id:${resourceId};request-id:${requestId};ts:${ts};`;
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      enc.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const sigBuf = await crypto.subtle.sign("HMAC", key, enc.encode(manifest));
    const sigBytes = new Uint8Array(sigBuf);

    const v1Clean = v1.toLowerCase();
    if (v1Clean.length !== sigBytes.length * 2 || !/^[0-9a-f]+$/.test(v1Clean)) {
      return { ok: false, reason: "Invalid signature" };
    }
    let diff = 0;
    for (let i = 0; i < sigBytes.length; i++) {
      const byteVal = parseInt(v1Clean.slice(i * 2, i * 2 + 2), 16);
      diff |= sigBytes[i] ^ byteVal;
    }
    if (diff !== 0) {
      return { ok: false, reason: "Invalid signature" };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: "Invalid signature" };
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    
    // CORS Headers
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, x-requested-with",
      "Access-Control-Max-Age": "86400",
    };

    const jsonResponse = (data, status = 200) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });

    // Handle CORS Preflight
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders,
      });
    }

    // API HEALTH CHECK
    if (url.pathname === "/api-health") {
      return new Response(JSON.stringify({ 
        status: "ok", 
        platform: "Cloudflare Worker",
        version: "1.0.2"
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    // DYNAMIC WEB APP MANIFEST (PDV, Atendimento, Entregas, Cardápio, Cozinha, TV)
    if (url.pathname === "/manifest.json" || url.pathname === "/api/manifest") {
      const type = (url.searchParams.get("type") || "").toLowerCase();
      const loja = (url.searchParams.get("loja") || "").trim();
      const lojaQuery = loja ? `&loja=${encodeURIComponent(loja)}` : "";
      const lojaHashQuery = loja ? `?loja=${encodeURIComponent(loja)}` : "";

      let name = loja ? `DevARONuvem - ${loja}` : "DevARONuvem - Gestão & PDV";
      let short_name = "DevARO";
      let start_url = loja ? `/?loja=${encodeURIComponent(loja)}` : "/";
      let appId = loja ? `/app-${encodeURIComponent(loja)}` : "/";

      if (type === "pdv") {
        name = loja ? `PDV - ${loja}` : "PDV Frente de Caixa";
        short_name = "PDV";
        start_url = `/?type=pdv${lojaQuery}#/pdv${lojaHashQuery}`;
        appId = loja ? `/pdv-${encodeURIComponent(loja)}` : "/pdv";
      } else if (type === "atendente" || type === "atendimento") {
        name = loja ? `Atendimento - ${loja}` : "Painel Atendente";
        short_name = "Atendente";
        start_url = `/?type=atendente${lojaQuery}#/atendimento${lojaHashQuery}`;
        appId = loja ? `/atendente-${encodeURIComponent(loja)}` : "/atendente";
      } else if (type === "entregador" || type === "entregas") {
        name = loja ? `Entregas - ${loja}` : "Painel Entregas";
        short_name = "Entregas";
        start_url = `/?type=entregador${lojaQuery}#/entregas${lojaHashQuery}`;
        appId = loja ? `/entregas-${encodeURIComponent(loja)}` : "/entregas";
      } else if (type === "cardapio") {
        name = loja ? `Cardápio - ${loja}` : "Cardápio Digital";
        short_name = "Cardápio";
        start_url = `/?type=cardapio${lojaQuery}#/cardapio${lojaHashQuery}`;
        appId = loja ? `/cardapio-${encodeURIComponent(loja)}` : "/cardapio";
      } else if (type === "cozinha" || type === "producao") {
        name = loja ? `Produção - ${loja}` : "Painel de Produção";
        short_name = "Produção";
        start_url = `/?type=cozinha${lojaQuery}#/cozinha${lojaHashQuery}`;
        appId = loja ? `/cozinha-${encodeURIComponent(loja)}` : "/cozinha";
      } else if (type === "tv") {
        name = loja ? `Painel TV - ${loja}` : "Painel TV";
        short_name = "Painel TV";
        start_url = `/?type=tv${lojaQuery}#/tv${lojaHashQuery}`;
        appId = loja ? `/tv-${encodeURIComponent(loja)}` : "/tv";
      }

      const manifest = {
        id: appId,
        name,
        short_name,
        description: `Aplicativo oficial ${name}.`,
        start_url,
        scope: "/",
        display: "standalone",
        background_color: "#ffffff",
        theme_color: "#001F3F",
        orientation: "any",
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
        ],
        shortcuts: [
          { name: "PDV Frente de Caixa", short_name: "PDV", url: `/?type=pdv${lojaQuery}#/pdv${lojaHashQuery}`, icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
          { name: "Atendimento", short_name: "Atendimento", url: `/?type=atendente${lojaQuery}#/atendimento${lojaHashQuery}`, icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
          { name: "Entregas", short_name: "Entregas", url: `/?type=entregador${lojaQuery}#/entregas${lojaHashQuery}`, icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
          { name: "Cardápio Digital", short_name: "Cardápio", url: `/?type=cardapio${lojaQuery}#/cardapio${lojaHashQuery}`, icons: [{ src: "/icon-192.png", sizes: "192x192" }] }
        ]
      };

      return new Response(JSON.stringify(manifest), {
        status: 200,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/manifest+json; charset=utf-8",
          "Cache-Control": "no-store, no-cache, must-revalidate"
        }
      });
    }

    // =========================
    // ECOSYSTEM BILLING ROUTES
    // =========================
    if (url.pathname === "/api/ecosystem-billing/config" && request.method === "GET") {
      try {
        const master = await verifyMasterAdmin(request, env);
        if (!master) return jsonResponse({ error: "Acesso não autorizado." }, 401);

        const { dbUrl, dbToken } = getMainTursoCreds(env);
        const cfg = await getMasterMpConfig(dbUrl, dbToken);
        return jsonResponse({
          isActive: cfg.isActive,
          publicKey: cfg.publicKey,
          hasAccessToken: Boolean(cfg.accessToken),
          accessTokenPreview: maskSecret(cfg.accessToken),
          hasWebhookSecret: Boolean(cfg.webhookSecret),
          webhookSecretPreview: maskSecret(cfg.webhookSecret),
        });
      } catch (err) {
        console.error("[ECO BILLING] Config load error:", err);
        return jsonResponse({ error: "Erro ao carregar configuração de cobrança." }, 500);
      }
    }

    if (url.pathname === "/api/ecosystem-billing/config" && request.method === "POST") {
      try {
        const master = await verifyMasterAdmin(request, env);
        if (!master) return jsonResponse({ error: "Acesso não autorizado." }, 401);

        const body = await request.json().catch(() => ({}));
        const { isActive, accessToken, publicKey, webhookSecret } = body || {};
        const { dbUrl, dbToken } = getMainTursoCreds(env);
        const existing = await getMasterMpConfig(dbUrl, dbToken);

        const nextAccessToken = typeof accessToken === "string" && accessToken.trim()
          ? accessToken.trim()
          : existing.accessToken;
        const nextWebhookSecret = typeof webhookSecret === "string" && webhookSecret.trim()
          ? webhookSecret.trim()
          : existing.webhookSecret;
        const nextPublicKey = typeof publicKey === "string" ? publicKey.trim() : existing.publicKey;
        const nextIsActive = Boolean(isActive);

        await ensureEcoBillingTable(dbUrl, dbToken);
        await queryTurso(dbUrl, dbToken, [
          {
            q: `INSERT INTO ecosystem_billing_config (id, isActive, accessToken, publicKey, webhookSecret, updatedAt)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                  isActive = excluded.isActive,
                  accessToken = excluded.accessToken,
                  publicKey = excluded.publicKey,
                  webhookSecret = excluded.webhookSecret,
                  updatedAt = excluded.updatedAt`,
            params: ["master", nextIsActive ? 1 : 0, nextAccessToken, nextPublicKey, nextWebhookSecret, Date.now()],
          },
        ]);

        masterMpCache = null;
        return jsonResponse({
          success: true,
          isActive: nextIsActive,
          publicKey: nextPublicKey,
          hasAccessToken: Boolean(nextAccessToken),
          accessTokenPreview: maskSecret(nextAccessToken),
          hasWebhookSecret: Boolean(nextWebhookSecret),
          webhookSecretPreview: maskSecret(nextWebhookSecret),
        });
      } catch (err) {
        console.error("[ECO BILLING] Config save error:", err);
        return jsonResponse({ error: err?.message || "Erro ao salvar configuração de cobrança." }, 500);
      }
    }

    if (url.pathname.startsWith("/api/ecosystem-billing/public-status/") && request.method === "GET") {
      const storeId = decodeURIComponent(url.pathname.slice("/api/ecosystem-billing/public-status/".length)).trim();
      if (!storeId || storeId.length > 128) return jsonResponse({ error: "ID inválido." }, 400);

      try {
        const { dbUrl, dbToken } = getMainTursoCreds(env);
        const [mpConfig, storeResult] = await Promise.all([
          getMasterMpConfig(dbUrl, dbToken),
          queryTurso(dbUrl, dbToken, [
            { q: "SELECT id, isActive, settings FROM store_profiles WHERE id = ? LIMIT 1", params: [storeId] },
          ]),
        ]);

        const store = storeResult?.[0]?.[0];
        if (!store) return jsonResponse({ error: "Loja não encontrada." }, 404);

        const parsedSettings =
          typeof store.settings === "string"
            ? (() => { try { return JSON.parse(store.settings); } catch { return {}; } })()
            : (store.settings || {});

        return jsonResponse({
          storeId,
          isActive: Boolean(store.isActive),
          isMasterPaymentConfigured: Boolean(mpConfig.isActive && mpConfig.accessToken),
          billing: normalizeBillingConfig(parsedSettings.billing),
        });
      } catch (err) {
        console.error("[ECO BILLING] public-status error:", err);
        return jsonResponse({ error: "Erro ao consultar status da assinatura." }, 500);
      }
    }

    if (url.pathname === "/api/ecosystem-billing/create-pix" && request.method === "POST") {
      try {
        const body = await request.json().catch(() => ({}));
        const storeId = String(body?.storeId || "").trim();
        if (!storeId || storeId.length > 128) return jsonResponse({ error: "Loja não identificada." }, 400);

        const { dbUrl, dbToken } = getMainTursoCreds(env);
        const mpConfig = await getMasterMpConfig(dbUrl, dbToken);
        if (!mpConfig.isActive || !mpConfig.accessToken) {
          return jsonResponse({ error: "Automação de pagamento Mercado Pago não está ativa no painel Master." }, 400);
        }

        const [storeRows] = await queryTurso(dbUrl, dbToken, [
          { q: "SELECT id, slug, name, settings FROM store_profiles WHERE id = ? LIMIT 1", params: [storeId] },
        ]);
        const store = storeRows?.[0];
        if (!store) return jsonResponse({ error: "Loja não encontrada." }, 404);

        const parsedSettings =
          typeof store.settings === "string"
            ? (() => { try { return JSON.parse(store.settings); } catch { return {}; } })()
            : (store.settings || {});
        const billing = normalizeBillingConfig(parsedSettings.billing);
        const charge = calculateBillingCharge(billing);

        if (charge.finalAmount <= 0) {
          return jsonResponse({ error: "Valor da mensalidade não configurado para esta loja." }, 400);
        }

        const notificationUrl = !url.host.includes("localhost")
          ? `${url.origin}/api/webhooks/ecosystem-mercadopago`
          : undefined;

        const payload = {
          transaction_amount: Number(charge.finalAmount.toFixed(2)),
          description: `Assinatura ${billing.billingCycle === "ANNUAL" ? "Anual" : "Mensal"} - ${store.name}`,
          payment_method_id: "pix",
          external_reference: `eco_${store.id}_${billing.billingCycle}_${Date.now()}`,
          notification_url: notificationUrl,
          metadata: {
            type: "ecosystem_subscription",
            store_id: store.id,
            cycle: billing.billingCycle,
          },
          payer: {
            email: `cobranca+${store.slug || store.id}@devaro.app`,
            first_name: String(store.name || "Lojista").slice(0, 60),
          },
        };

        const resp = await fetch("https://api.mercadopago.com/v1/payments", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${mpConfig.accessToken}`,
            "X-Idempotency-Key": `eco-pix-${store.id}-${Math.floor(Date.now() / 15000)}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        });

        const data = await resp.json();
        if (!resp.ok) {
          console.error("[ECO BILLING] Create Pix Error:", data);
          return jsonResponse({ error: data?.message || "Erro ao gerar PIX no Mercado Pago." }, 400);
        }

        return jsonResponse({
          id: data.id,
          qr_code: data.point_of_interaction?.transaction_data?.qr_code,
          qr_code_base64: data.point_of_interaction?.transaction_data?.qr_code_base64,
          amount: charge.finalAmount,
        });
      } catch (err) {
        console.error("[ECO BILLING] create-pix error:", err);
        return jsonResponse({ error: "Erro interno ao gerar PIX da assinatura." }, 500);
      }
    }

    if (url.pathname === "/api/ecosystem-billing/create-preference" && request.method === "POST") {
      try {
        const body = await request.json().catch(() => ({}));
        const storeId = String(body?.storeId || "").trim();
        const rawOrigin = typeof body?.returnOrigin === "string" ? body.returnOrigin : "";
        if (!storeId || storeId.length > 128) return jsonResponse({ error: "Loja não identificada." }, 400);

        const { dbUrl, dbToken } = getMainTursoCreds(env);
        const mpConfig = await getMasterMpConfig(dbUrl, dbToken);
        if (!mpConfig.isActive || !mpConfig.accessToken) {
          return jsonResponse({ error: "Automação de pagamento Mercado Pago não está ativa no painel Master." }, 400);
        }

        const [storeRows] = await queryTurso(dbUrl, dbToken, [
          { q: "SELECT id, slug, name, settings FROM store_profiles WHERE id = ? LIMIT 1", params: [storeId] },
        ]);
        const store = storeRows?.[0];
        if (!store) return jsonResponse({ error: "Loja não encontrada." }, 404);

        const parsedSettings =
          typeof store.settings === "string"
            ? (() => { try { return JSON.parse(store.settings); } catch { return {}; } })()
            : (store.settings || {});
        const billing = normalizeBillingConfig(parsedSettings.billing);
        const charge = calculateBillingCharge(billing);

        if (charge.finalAmount <= 0) {
          return jsonResponse({ error: "Valor da mensalidade não configurado para esta loja." }, 400);
        }

        let safeOrigin = url.origin;
        if (rawOrigin) {
          try {
            const u = new URL(rawOrigin);
            if ((u.protocol === "https:" || u.protocol === "http:") && u.host === url.host) {
              safeOrigin = u.origin;
            }
          } catch {}
        }

        const slugQuery = store.slug ? `loja=${encodeURIComponent(store.slug)}&` : "";
        const notificationUrl = !url.host.includes("localhost")
          ? `${url.origin}/api/webhooks/ecosystem-mercadopago`
          : undefined;

        const prefPayload = {
          items: [
            {
              id: `eco_plan_${store.id}`,
              title: `Assinatura ${billing.billingCycle === "ANNUAL" ? "Anual" : "Mensal"} - ${store.name}`,
              quantity: 1,
              unit_price: charge.finalAmount,
              currency_id: "BRL",
            },
          ],
          external_reference: `eco_${store.id}_${billing.billingCycle}_${Date.now()}`,
          notification_url: notificationUrl,
          metadata: {
            type: "ecosystem_subscription",
            store_id: store.id,
            cycle: billing.billingCycle,
          },
          back_urls: {
            success: `${safeOrigin}/?${slugQuery}billing_payment=success`,
            failure: `${safeOrigin}/?${slugQuery}billing_payment=failure`,
            pending: `${safeOrigin}/?${slugQuery}billing_payment=pending`,
          },
          auto_return: "approved",
        };

        const resp = await fetch("https://api.mercadopago.com/checkout/preferences", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${mpConfig.accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(prefPayload),
        });

        const result = await resp.json();
        if (!resp.ok) {
          console.error("[ECO BILLING] create-preference MP error:", result);
          return jsonResponse({ error: result?.message || "Erro ao gerar link de pagamento Mercado Pago." }, 500);
        }

        return jsonResponse({
          id: result.id,
          init_point: result.init_point,
          amount: charge.finalAmount,
        });
      } catch (err) {
        console.error("[ECO BILLING] create-preference error:", err);
        return jsonResponse({ error: "Erro ao gerar link de pagamento Mercado Pago." }, 500);
      }
    }

    if (url.pathname.startsWith("/api/ecosystem-billing/verify-payment/") && request.method === "GET") {
      const paymentId = decodeURIComponent(url.pathname.slice("/api/ecosystem-billing/verify-payment/".length)).trim();
      const storeId = (url.searchParams.get("storeId") || "").trim() || undefined;
      try {
        const { dbUrl, dbToken } = getMainTursoCreds(env);
        const outcome = await verifyAndConfirmEcosystemPayment(dbUrl, dbToken, paymentId, storeId);
        return jsonResponse(outcome);
      } catch (err) {
        console.error("[ECO BILLING] verify-payment error:", err);
        return jsonResponse({ approved: false, message: "Erro ao verificar pagamento." }, 500);
      }
    }

    if (url.pathname === "/api/webhooks/ecosystem-mercadopago" && request.method === "POST") {
      try {
        const signatureHeader = request.headers.get("x-signature") || "";
        const requestId = request.headers.get("x-request-id") || "";
        const body = await request.json().catch(() => ({}));
        const { dbUrl, dbToken } = getMainTursoCreds(env);
        const mpConfig = await getMasterMpConfig(dbUrl, dbToken);

        const dataId = body?.data?.id || body?.id || url.searchParams.get("data.id") || url.searchParams.get("id");
        if (mpConfig.webhookSecret && signatureHeader) {
          const check = await verifyMpWebhookSignature(mpConfig.webhookSecret, signatureHeader, requestId, dataId);
          if (!check.ok) {
            return new Response(check.reason || "Invalid signature", { status: 403, headers: corsHeaders });
          }
        }

        const action = body?.action || body?.topic || url.searchParams.get("topic");
        if (dataId && (action === "payment.created" || action === "payment.updated" || action === "payment" || body?.type === "payment")) {
          await verifyAndConfirmEcosystemPayment(dbUrl, dbToken, String(dataId));
        }

        return jsonResponse({ status: "success" });
      } catch (error) {
        console.error("[ECO MP WEBHOOK] Unexpected error:", error);
        return jsonResponse({ error: "Internal server error" }, 500);
      }
    }

    // MERCADO PAGO WEBHOOK (Notifications)
    if (url.pathname === "/api/webhooks/mercadopago" && request.method === "POST") {
      try {
        const urlParams = new URL(request.url).searchParams;
        const topic = urlParams.get("topic") || urlParams.get("type");
        const id = urlParams.get("id") || urlParams.get("data.id");
        
        let status = '';
        let external_reference = '';
        
        // As MP webhook doesn't include the full transaction body, we typically need to fetch it
        // However, we can also extract information if it's a payment webhook
        if (topic === 'payment' && id) {
          // Since we need to query the DB but we don't know the exact order ID yet without querying MP,
          // Let's get the slug first
          const slug = urlParams.get('slug');
          
          if (slug) {
              const mainTursoUrl = "https://produtodevaro-auricleciorocha30-byte.aws-us-east-1.turso.io";
              const mainTursoToken = "eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9.eyJhIjoicnciLCJpYXQiOjE3NzIxMzYwOTMsImlkIjoiMDE5YzliNzctZGMwMS03MmIwLWFmYWItYWRlOGY0MjM5YTBjIiwicmlkIjoiYTQyYjFmY2EtYjc0YS00MGMwLTk3M2QtODlmNmFlMTBkYzFiIn0.A7LAbG4yZ70-XPczvHXgaVUm2t_rJuTlsMpefd86FVprMb50rPZU5aICZdVvQvXpdnwOiav_nNMRCOOmi2cQDQ";
              
              let targetDbUrl = mainTursoUrl;
              let targetDbToken = mainTursoToken;
              let onlinePaymentAccessToken = '';

              try {
                  const querySql = `SELECT dbUrl, dbAuthToken, settings FROM store_profiles WHERE slug = ? LIMIT 1`;
                  const resp = await fetch(mainTursoUrl, {
                      method: 'POST',
                      headers: { 'Authorization': `Bearer ${mainTursoToken}`, 'Content-Type': 'application/json' },
                      body: JSON.stringify({ statements: [{ q: querySql, params: [slug] }] })
                  });
                  const json = await resp.json();
                  if (json[0]?.results?.rows?.length > 0) {
                      const row = json[0].results.rows[0];
                      const cols = json[0].results.columns;
                      const dbUrlIndex = cols.indexOf('dbUrl');
                      const dbTokenIndex = cols.indexOf('dbAuthToken');
                      const settingsIndex = cols.indexOf('settings');
                      
                      if (row[dbUrlIndex] && row[dbTokenIndex]) {
                          targetDbUrl = row[dbUrlIndex].replace('libsql://', 'https://');
                          targetDbToken = row[dbTokenIndex];
                          
                          if (row[settingsIndex]) {
                            try {
                               const storeSettings = JSON.parse(row[settingsIndex]);
                               onlinePaymentAccessToken = storeSettings.onlinePaymentAccessToken;
                            } catch(e){}
                          }
                      }
                  }
                  
                  if (onlinePaymentAccessToken) {
                      const mpResp = await fetch(`https://api.mercadopago.com/v1/payments/${id}`, {
                          headers: { 'Authorization': `Bearer ${onlinePaymentAccessToken}` }
                      });
                      const mpData = await mpResp.json();
                      
                      if (mpData && mpData.status) {
                          status = mpData.status;
                          external_reference = mpData.external_reference;
                          
                          if (external_reference) {
                              let newStatus = 'AGUARDANDO_PAGAMENTO';
                              if (status === 'approved') newStatus = 'PAGO';
                              else if (status === 'cancelled' || status === 'rejected') newStatus = 'CANCELADO';
                    
                              const updateSql = `UPDATE orders SET status = ? WHERE id = ? OR id = ?`;
                              await fetch(targetDbUrl, {
                                method: 'POST',
                                headers: { 'Authorization': `Bearer ${targetDbToken}`, 'Content-Type': 'application/json' },
                                body: JSON.stringify({ statements: [{ q: updateSql, params: [newStatus, external_reference, isNaN(Number(external_reference)) ? -1 : Number(external_reference)] }] })
                              });
                          }
                      }
                  }
              } catch (e) {
                  console.error("MP Webhook failed:", e);
              }
          }
        }
        return new Response("OK", { status: 200, headers: corsHeaders });
      } catch (error) {
        return new Response("OK", { status: 200, headers: corsHeaders }); 
      }
    }



    // MERCADO PAGO CREATE PREFERENCE
    if (url.pathname === "/api/mercado-pago/create-preference" && request.method === "POST") {
      try {
        const body = await request.json();
        const { accessToken, orderData, storeUrl, storeSlug } = body;

        if (!accessToken) {
          return new Response(JSON.stringify({ error: "Access Token não fornecido." }), { status: 400, headers: corsHeaders });
        }

        const items = orderData.items.map((item) => ({
          id: String(item.productId || item.id || 'item').substring(0, 256),
          title: String(item.name || 'Item').substring(0, 256),
          quantity: 1, // MP requires integer, so we set 1 and multiply price
          unit_price: Number((Number(item.price || 0) * Number(item.quantity || 1)).toFixed(2)),
          currency_id: 'BRL'
        }));
        
        if (orderData.deliveryFee > 0) items.push({ id: 'delivery_fee', title: 'Taxa de Entrega', quantity: 1, unit_price: Number(orderData.deliveryFee), currency_id: 'BRL' });
        if (orderData.serviceFee > 0) items.push({ id: 'service_fee', title: 'Taxa de Serviço', quantity: 1, unit_price: Number(orderData.serviceFee), currency_id: 'BRL' });
        
        let amountToCharge = Number(orderData.total);
        if (orderData.paymentDetails) {
          try {
            const details = JSON.parse(orderData.paymentDetails);
            const onlinePayment = details.find((d) => d.method === 'ONLINE');
            if (onlinePayment) amountToCharge = Number(onlinePayment.amount);
          } catch (e) {}
        }

        const payload = {
          items: (orderData.discountAmount > 0 || amountToCharge !== orderData.total) 
            ? [{ id: String(orderData.id).substring(0, 256), title: `Pedido #${orderData.displayId || ''}`, quantity: 1, unit_price: Number(amountToCharge), currency_id: 'BRL' }]
            : items,
          external_reference: String(orderData.id),
          notification_url: `${new URL(request.url).origin}/api/webhooks/mercadopago?slug=${storeSlug}`,
          back_urls: {
            success: storeUrl.includes('?') ? `${storeUrl}&payment=success&orderId=${orderData.id}` : `${storeUrl}?payment=success&orderId=${orderData.id}`,
            failure: storeUrl.includes('?') ? `${storeUrl}&payment=failure&orderId=${orderData.id}` : `${storeUrl}?payment=failure&orderId=${orderData.id}`,
            pending: storeUrl.includes('?') ? `${storeUrl}&payment=pending&orderId=${orderData.id}` : `${storeUrl}?payment=pending&orderId=${orderData.id}`
          },
          auto_return: 'approved',
          payment_methods: {
            excluded_payment_methods: [],
            excluded_payment_types: [
              { id: "ticket" } 
            ],
            installments: 12,
            default_payment_method_id: null
          }
        };

        const resp = await fetch('https://api.mercadopago.com/checkout/preferences', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(payload)
        });

        const data = await resp.json();
        if (!resp.ok) {
           console.error("Mercado Pago Error:", data);
           throw new Error(data.message || JSON.stringify(data) || 'Erro ao criar preferência do Mercado Pago');
        }

        return new Response(JSON.stringify({ init_point: data.init_point, id: data.id }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      } catch (error) {
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: corsHeaders });
      }
    }



    
    // MERCADO PAGO PIX CHECK STATUS
    if (url.pathname.startsWith("/api/mercado-pago/payment-status/") && request.method === "GET") {
      try {
        const id = url.pathname.split("/").pop();
        const accessToken = url.searchParams.get("accessToken");

        if (!accessToken) return new Response(JSON.stringify({ error: 'Access Token não fornecido.' }), { status: 400, headers: corsHeaders });

        const resp = await fetch(`https://api.mercadopago.com/v1/payments/${id}`, { 
           headers: { 'Authorization': `Bearer ${accessToken}` } 
        });
        const data = await resp.json();
        
        return new Response(JSON.stringify(data), { status: resp.status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      } catch (error) {
        return new Response(JSON.stringify({ error: 'Erro ao consultar status.' }), { status: 500, headers: corsHeaders });
      }
    }

    // MERCADO PAGO CREATE PIX
    if (url.pathname === "/api/mercado-pago/create-pix" && request.method === "POST") {
      try {
        const body = await request.json();
        const { accessToken, orderData, storeSlug } = body;

        if (!accessToken) {
          return new Response(JSON.stringify({ error: "Access Token não fornecido." }), { status: 400, headers: corsHeaders });
        }

        let amountToCharge = Number(orderData.total);
        if (orderData.paymentDetails) {
          try {
            const details = JSON.parse(orderData.paymentDetails);
            const onlinePayment = details.find((d) => d.method === 'ONLINE' || d.method === 'PIX');
            if (onlinePayment) amountToCharge = Number(onlinePayment.amount);
          } catch (e) {}
        }

        const payload = {
          transaction_amount: Number(amountToCharge.toFixed(2)),
          description: `Pedido #${orderData.displayId || ''}`,
          payment_method_id: "pix",
          external_reference: String(orderData.id),
          notification_url: `${new URL(request.url).origin}/api/webhooks/mercadopago?slug=${storeSlug}`,
          payer: {
            email: "cliente@email.com",
            first_name: orderData.customerName ? orderData.customerName.split(' ')[0] : "Cliente"
          }
        };

        const resp = await fetch('https://api.mercadopago.com/v1/payments', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'X-Idempotency-Key': String(orderData.id) + '-' + new Date().getTime(),
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(payload)
        });

        const data = await resp.json();
        if (!resp.ok) {
           console.error("Mercado Pago Pix Error:", data);
           throw new Error(data.message || JSON.stringify(data) || 'Erro ao gerar Pix no Mercado Pago');
        }

        return new Response(JSON.stringify({ 
          qr_code: data.point_of_interaction?.transaction_data?.qr_code,
          qr_code_base64: data.point_of_interaction?.transaction_data?.qr_code_base64,
          id: data.id 
        }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      } catch (error) {
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: corsHeaders });
      }
    }

    // MERCADO PAGO POINT CREATE PAYMENT INTENT
    if (url.pathname === "/api/mercado-pago/point/create-payment-intent" && request.method === "POST") {
      try {
        const body = await request.json();
        const { accessToken, deviceId, amount, description, externalReference } = body;
        
        if (!accessToken || !deviceId) {
           return new Response(JSON.stringify({ error: 'Access Token ou Device ID não fornecido.' }), { status: 400, headers: corsHeaders });
        }

        const resp = await fetch(`https://api.mercadopago.com/point/integration-api/devices/${deviceId}/payment-intents`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            amount: Math.round(amount * 100) / 100, 
            description: description || 'Venda PDV', 
            external_reference: externalReference, 
            payment: { installments: 1, type: 'credit_card' } 
          })
        });
        
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.message || 'Erro na maquininha.');

        return new Response(JSON.stringify(data), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      } catch (error) {
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: corsHeaders });
      }
    }

    // MERCADO PAGO POINT CHECK PAYMENT INTENT
    if (url.pathname.startsWith("/api/mercado-pago/point/payment-intent/") && request.method === "GET") {
      try {
        const id = url.pathname.split("/").pop();
        const accessToken = url.searchParams.get("accessToken");

        if (!accessToken) return new Response(JSON.stringify({ error: 'Access Token não fornecido.' }), { status: 400, headers: corsHeaders });

        const resp = await fetch(`https://api.mercadopago.com/point/integration-api/payment-intents/${id}`, { 
           headers: { 'Authorization': `Bearer ${accessToken}` } 
        });
        const data = await resp.json();
        
        return new Response(JSON.stringify(data), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      } catch (error) {
        return new Response(JSON.stringify({ error: 'Erro ao consultar status.' }), { status: 500, headers: corsHeaders });
      }
    }

    // FOCUS NFE EMIT
    if (url.pathname === "/api/focus-nfe/emit-nfce" && request.method === "POST") {
      try {
        const body = await request.json();
        const { token, environment, nfceData, reference } = body;
        if (!token) return new Response(JSON.stringify({ error: 'Token não fornecido.' }), { status: 400, headers: corsHeaders });
        const baseUrl = environment === 'production' ? 'https://api.focusnfe.com.br' : 'https://homologacao.focusnfe.com.br';
        const resp = await fetch(`${baseUrl}/v2/nfce?ref=${reference}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Basic ${btoa(token + ':')}` },
          body: JSON.stringify(nfceData)
        });
        const data = await resp.json();
        return new Response(JSON.stringify(data), { status: resp.status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      } catch (error) {
        return new Response(JSON.stringify({ error: 'Erro na Focus NFe.' }), { status: 500, headers: corsHeaders });
      }
    }

    // FOCUS NFE CONSULT
    if (url.pathname === "/api/focus-nfe/consult-nfce" && request.method === "GET") {
      try {
        const token = url.searchParams.get("token");
        const environment = url.searchParams.get("environment");
        const reference = url.searchParams.get("reference");
        if (!token || !reference) return new Response(JSON.stringify({ error: 'Dados incompletos.' }), { status: 400, headers: corsHeaders });
        const baseUrl = environment === 'production' ? 'https://api.focusnfe.com.br' : 'https://homologacao.focusnfe.com.br';
        const resp = await fetch(`${baseUrl}/v2/nfce/${reference}`, { headers: { 'Authorization': `Basic ${btoa(token + ':')}` } });
        const data = await resp.json();
        return new Response(JSON.stringify(data), { status: resp.status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      } catch (error) {
        return new Response(JSON.stringify({ error: 'Erro de consulta.' }), { status: 500, headers: corsHeaders });
      }
    }

    // FOCUS NFE CANCEL
    if (url.pathname === "/api/focus-nfe/cancel-nfce" && request.method === "DELETE") {
      try {
        const body = await request.json();
        const { token, environment, reference, justificativa } = body;
        if (!token || !reference) return new Response(JSON.stringify({ error: 'Dados incompletos.' }), { status: 400, headers: corsHeaders });
        const baseUrl = environment === 'production' ? 'https://api.focusnfe.com.br' : 'https://homologacao.focusnfe.com.br';
        const resp = await fetch(`${baseUrl}/v2/nfce/${reference}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Basic ${btoa(token + ':')}` },
          body: JSON.stringify({ justificativa: justificativa || 'Cancelamento solicitado.' })
        });
        const data = await resp.json();
        return new Response(JSON.stringify(data), { status: resp.status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      } catch (error) {
        return new Response(JSON.stringify({ error: 'Erro ao cancelar.' }), { status: 500, headers: corsHeaders });
      }
    }

    // FOCUS NFE BACKUPS
    if (url.pathname === "/api/focus-nfe/backups" && request.method === "GET") {
      try {
        const token = url.searchParams.get("token");
        const environment = url.searchParams.get("environment");
        const cnpj = url.searchParams.get("cnpj");
        if (!token || !cnpj) return new Response(JSON.stringify({ error: 'Dados incompletos.' }), { status: 400, headers: corsHeaders });
        const cleanCnpj = String(cnpj).replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        if (!/^[A-Z0-9]{12}\d{2}$/.test(cleanCnpj)) {
          return new Response(JSON.stringify({ error: 'CNPJ inválido. Use 14 caracteres (letras A-Z e números nas 12 primeiras posições, e 2 dígitos finais).' }), { status: 400, headers: corsHeaders });
        }
        const baseUrl = environment === 'production' ? 'https://api.focusnfe.com.br' : 'https://homologacao.focusnfe.com.br';
        const resp = await fetch(`${baseUrl}/v2/backups/${cleanCnpj}.json`, {
          headers: { 'Authorization': `Basic ${btoa(token + ':')}` }
        });
        const text = await resp.text();
        let data;
        try {
          data = JSON.parse(text);
        } catch (e) {
          if (text.includes('HTTP Basic: Access denied')) {
            return new Response(JSON.stringify({ error: `Acesso negado: O token configurado é inválido para este ambiente.` }), { status: 401, headers: corsHeaders });
          }
          return new Response(JSON.stringify({ error: `Erro na Focus NFe: ${text.substring(0, 100)}` }), { status: resp.status, headers: corsHeaders });
        }
        return new Response(JSON.stringify(data), { status: resp.status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      } catch (error) {
        return new Response(JSON.stringify({ error: 'Erro ao buscar backups.' }), { status: 500, headers: corsHeaders });
      }
    }

    // FOCUS NFE DOWNLOAD BACKUP
    if (url.pathname === "/api/focus-nfe/download-backup" && request.method === "GET") {
      try {
        const token = url.searchParams.get("token");
        const environment = url.searchParams.get("environment");
        const backupPath = url.searchParams.get("path");
        if (!token || !backupPath) return new Response(JSON.stringify({ error: 'Dados incompletos.' }), { status: 400, headers: corsHeaders });
        const baseUrl = environment === 'production' ? 'https://api.focusnfe.com.br' : 'https://homologacao.focusnfe.com.br';
        const resp = await fetch(`${baseUrl}${backupPath}`, {
          headers: { 'Authorization': `Basic ${btoa(token + ':')}` }
        });
        if (!resp.ok) {
          return new Response(JSON.stringify({ error: `Erro ao baixar da Focus NFe.` }), { status: resp.status, headers: corsHeaders });
        }
        const blob = await resp.blob();
        const contentType = resp.headers.get('content-type') || 'application/zip';
        const contentDisposition = resp.headers.get('content-disposition') || `attachment; filename="backup.zip"`;
        return new Response(blob, {
          status: 200,
          headers: {
            ...corsHeaders,
            'Content-Type': contentType,
            'Content-Disposition': contentDisposition
          }
        });
      } catch (error) {
        return new Response(JSON.stringify({ error: 'Erro ao transferir arquivo.' }), { status: 500, headers: corsHeaders });
      }
    }

    // BARCODE LOOKUP
    if (url.pathname.startsWith("/api/barcode-lookup/") && request.method === "GET") {
      try {
        const code = url.pathname.split("/").pop();
        const resp = await fetch(`https://world.openfoodfacts.org/api/v0/product/${code}.json`);
        const data = await resp.json();
        if (data.status === 1) {
          return new Response(JSON.stringify({ name: data.product.product_name || '', description: data.product.generic_name || '', brand: data.product.brands || '', ncm: '21069090' }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" }});
        } else {
          return new Response(JSON.stringify({ error: 'Não encontrado.' }), { status: 404, headers: corsHeaders });
        }
      } catch (error) {
         return new Response(JSON.stringify({ error: 'Erro no serviço.' }), { status: 500, headers: corsHeaders });
      }
    }

    // ASSET FALLBACK
    try {
      const response = await env.ASSETS.fetch(request);
      // Se o arquivo não existir (404), garantimos que não retorne 500 no Worker
      if (response.status === 404 && (url.pathname.endsWith(".ico") || url.pathname.endsWith(".png"))) {
        return new Response(null, { status: 204, headers: corsHeaders });
      }
      return response;
    } catch (e) {
      console.error("Asset fetch failed:", e);
      // Fallback para SPA (index.html) ou erro silencioso para ícones
      if (url.pathname.endsWith(".ico")) {
        return new Response(null, { status: 204, headers: corsHeaders });
      }
      return new Response("Asset missing", { status: 404, headers: corsHeaders });
    }
  }
};
