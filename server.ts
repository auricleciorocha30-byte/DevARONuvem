import express from 'express';
import cors from 'cors';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import { MercadoPagoConfig, Preference } from 'mercadopago';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import crypto from 'crypto';
import fs from 'fs';
import { supabase } from './lib/supabase.ts';
import { ALLOWED_EMAILS } from './constants.ts';
import { calculateBillingCharge, computeNextDueAtAfterPayment, normalizeBillingConfig } from './lib/billing.ts';

const firebaseAppletConfig = JSON.parse(
  fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'firebase-applet-config.json'), 'utf-8')
);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const app = express();
const PORT = 3000;

// Configuração de Rate Limit (Proteção contra força bruta e DDoS)
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutos
  max: 500, // Limite de 500 requisições por IP por janela
  standardHeaders: true, // Retorna informação no `RateLimit-*` headers
  legacyHeaders: false, // Desabilita `X-RateLimit-*` headers
  message: { error: 'Muitas requisições deste IP. Tente novamente mais tarde.' }
});

async function startServer() {
  // Configuração de Segurança (Helmets) - ajustado para permitir Vite/iFrame no ambiente de desenvolvimento
  app.use(helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" }
  }));
  
  app.use(limiter);
  app.use(cors());
  app.use(express.json({ 
    limit: '10mb',
    // Capture raw body for signature verification if needed (MP usually uses headers + id)
    verify: (req: any, res, buf) => {
      req.rawBody = buf;
    }
  }));

  // Diagnostic route
  app.get('/api-health', (req, res) => {
    res.json({
      status: 'ok',
      message: 'Server is running',
      env: process.env.NODE_ENV || 'production',
      time: new Date().toISOString()
    });
  });

  // Create an API router
  const apiRouter = express.Router();

  // Test route on the router
  apiRouter.get('/test', (req, res) => {
    res.json({ message: 'API Router is reachable at /api/test' });
  });

  // Debug middleware for API routes
  apiRouter.use((req, res, next) => {
    console.log(`[API ROUTER LOG] ${req.method} ${req.url}`);
    next();
  });

  // Dynamic Web App Manifest tailored to context (PDV, Atendimento, Entregas, Cardápio, Cozinha, TV)
  const handleDynamicManifest = (req: express.Request, res: express.Response) => {
    const type = (req.query.type as string || '').toLowerCase();
    const loja = (req.query.loja as string || '').trim();
    const lojaQuery = loja ? `&loja=${encodeURIComponent(loja)}` : '';
    const lojaHashQuery = loja ? `?loja=${encodeURIComponent(loja)}` : '';

    let name = loja ? `DevARONuvem - ${loja}` : "DevARONuvem - Gestão & PDV";
    let short_name = "DevARO";
    let start_url = loja ? `/?loja=${encodeURIComponent(loja)}` : "/";
    let appId = loja ? `/app-${encodeURIComponent(loja)}` : "/";

    if (type === 'pdv') {
      name = loja ? `PDV - ${loja}` : "PDV Frente de Caixa";
      short_name = "PDV";
      start_url = `/?type=pdv${lojaQuery}#/pdv${lojaHashQuery}`;
      appId = loja ? `/pdv-${encodeURIComponent(loja)}` : "/pdv";
    } else if (type === 'atendente' || type === 'atendimento') {
      name = loja ? `Atendimento - ${loja}` : "Painel Atendente";
      short_name = "Atendente";
      start_url = `/?type=atendente${lojaQuery}#/atendimento${lojaHashQuery}`;
      appId = loja ? `/atendente-${encodeURIComponent(loja)}` : "/atendente";
    } else if (type === 'entregador' || type === 'entregas') {
      name = loja ? `Entregas - ${loja}` : "Painel Entregas";
      short_name = "Entregas";
      start_url = `/?type=entregador${lojaQuery}#/entregas${lojaHashQuery}`;
      appId = loja ? `/entregas-${encodeURIComponent(loja)}` : "/entregas";
    } else if (type === 'cardapio') {
      name = loja ? `Cardápio - ${loja}` : "Cardápio Digital";
      short_name = "Cardápio";
      start_url = `/?type=cardapio${lojaQuery}#/cardapio${lojaHashQuery}`;
      appId = loja ? `/cardapio-${encodeURIComponent(loja)}` : "/cardapio";
    } else if (type === 'cozinha' || type === 'producao') {
      name = loja ? `Produção - ${loja}` : "Painel de Produção";
      short_name = "Produção";
      start_url = `/?type=cozinha${lojaQuery}#/cozinha${lojaHashQuery}`;
      appId = loja ? `/cozinha-${encodeURIComponent(loja)}` : "/cozinha";
    } else if (type === 'tv') {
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
        {
          src: "/icon-192.png",
          sizes: "192x192",
          type: "image/png",
          purpose: "any"
        },
        {
          src: "/icon-512.png",
          sizes: "512x512",
          type: "image/png",
          purpose: "any"
        },
        {
          src: "/icon-maskable-512.png",
          sizes: "512x512",
          type: "image/png",
          purpose: "maskable"
        }
      ],
      shortcuts: [
        { name: "PDV Frente de Caixa", short_name: "PDV", url: `/?type=pdv${lojaQuery}#/pdv${lojaHashQuery}`, icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
        { name: "Atendimento", short_name: "Atendimento", url: `/?type=atendente${lojaQuery}#/atendimento${lojaHashQuery}`, icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
        { name: "Entregas", short_name: "Entregas", url: `/?type=entregador${lojaQuery}#/entregas${lojaHashQuery}`, icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
        { name: "Cardápio Digital", short_name: "Cardápio", url: `/?type=cardapio${lojaQuery}#/cardapio${lojaHashQuery}`, icons: [{ src: "/icon-192.png", sizes: "192x192" }] }
      ]
    };

    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json(manifest);
  };

  app.get('/manifest.json', handleDynamicManifest);
  app.get('/api/manifest', handleDynamicManifest);
  apiRouter.get('/manifest', handleDynamicManifest);

  // Service Worker route with root scope allowance
  app.get('/sw.js', (req, res) => {
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.setHeader('Service-Worker-Allowed', '/');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(process.cwd(), 'sw.js'));
  });

  // Serve static PWA icons from public directory without intercepting index.html
  app.use(express.static(path.join(process.cwd(), 'public'), { index: false }));

  // Mount the router on /api IMMEDIATELY to ensure priority
  app.use('/api', apiRouter);

  // API Route for Mercado Pago Checkout Pro
  apiRouter.post('/mercado-pago/create-preference', async (req, res) => {
    const { accessToken, orderData, storeUrl } = req.body;
    // ... logic remains same, just moved to router
    if (!accessToken) return res.status(400).json({ error: 'Access Token do Mercado Pago não fornecido.' });
    try {
      const client = new MercadoPagoConfig({ accessToken });
      const preference = new Preference(client);
      
      // Use quantity: 1 trick to avoid float errors with MP Pro
      const items = orderData.items.map((item: any) => ({
        id: item.productId || item.id,
        title: item.name,
        quantity: 1,
        unit_price: Number((Number(item.price) * Number(item.quantity)).toFixed(2)),
        currency_id: 'BRL'
      }));

      if (orderData.deliveryFee > 0) items.push({ id: 'delivery_fee', title: 'Taxa de Entrega', quantity: 1, unit_price: Number(orderData.deliveryFee), currency_id: 'BRL' });
      if (orderData.serviceFee > 0) items.push({ id: 'service_fee', title: 'Taxa de Serviço', quantity: 1, unit_price: Number(orderData.serviceFee), currency_id: 'BRL' });
      
      let amountToCharge = orderData.total;
      if (orderData.paymentDetails) {
        try {
          const details = JSON.parse(orderData.paymentDetails);
          const onlinePayment = details.find((d: any) => d.method === 'ONLINE');
          if (onlinePayment) amountToCharge = onlinePayment.amount;
        } catch (e) {}
      }

      const body = {
        items: (orderData.discountAmount > 0 || amountToCharge !== orderData.total) 
          ? [{ id: orderData.id, title: `Pedido #${orderData.displayId}`, quantity: 1, unit_price: amountToCharge, currency_id: 'BRL' }]
          : items,
        external_reference: orderData.id,
        back_urls: {
          success: `${storeUrl}?payment=success&orderId=${orderData.id}`,
          failure: `${storeUrl}?payment=failure&orderId=${orderData.id}`,
          pending: `${storeUrl}?payment=pending&orderId=${orderData.id}`
        },
        auto_return: 'approved' as const,
      };
      const result = await preference.create({ body });
      res.json({ init_point: result.init_point, id: result.id });
    } catch (error: any) {
      res.status(500).json({ error: 'Erro ao gerar pagamento online.' });
    }
  });

  // API Route for Mercado Pago Point
  apiRouter.post('/mercado-pago/point/create-payment-intent', async (req, res) => {
    const { accessToken, deviceId, amount, description, externalReference } = req.body;
    if (!accessToken || !deviceId) return res.status(400).json({ error: 'Access Token ou Device ID não fornecido.' });
    try {
      const resp = await fetch(`https://api.mercadopago.com/point/integration-api/devices/${deviceId}/payment-intents`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: Math.round(amount * 100) / 100, description: description || 'Venda PDV', external_reference: externalReference, payment: { installments: 1, type: 'credit_card' } })
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.message || 'Erro na maquininha.');
      res.json(data);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  apiRouter.get('/mercado-pago/point/payment-intent/:id', async (req, res) => {
    const { id } = req.params;
    const accessToken = req.query.accessToken as string;
    if (!accessToken) return res.status(400).json({ error: 'Access Token não fornecido.' });
    try {
      const resp = await fetch(`https://api.mercadopago.com/point/integration-api/payment-intents/${id}`, { headers: { 'Authorization': `Bearer ${accessToken}` } });
      const data = await resp.json();
      res.json(data);
    } catch (error: any) { res.status(500).json({ error: 'Erro ao consultar status.' }); }
  });

  // API Route for Mercado Pago PIX
  apiRouter.post('/mercado-pago/create-pix', async (req, res) => {
    const { accessToken, orderData, storeSlug } = req.body;
    if (!accessToken) return res.status(400).json({ error: 'Access Token do Mercado Pago não fornecido.' });
    
    try {
      let amountToCharge = Number(orderData.total);
      if (orderData.paymentDetails) {
        try {
          const details = typeof orderData.paymentDetails === 'string' ? JSON.parse(orderData.paymentDetails) : orderData.paymentDetails;
          const onlinePayment = details.find((d: any) => d.method === 'ONLINE' || d.method === 'PIX');
          if (onlinePayment) amountToCharge = Number(onlinePayment.amount);
        } catch (e) {}
      }

      const payload = {
        transaction_amount: Number(amountToCharge.toFixed(2)),
        description: `Pedido #${orderData.displayId || ''}`,
        payment_method_id: "pix",
        external_reference: String(orderData.id || `pos_${Date.now()}`),
        notification_url: storeSlug ? `https://${req.get('host')}/api/webhooks/mercadopago?slug=${storeSlug}` : undefined,
        payer: {
          email: "cliente@email.com",
          first_name: orderData.customerName ? orderData.customerName.split(' ')[0] : "Cliente"
        }
      };

      const resp = await fetch('https://api.mercadopago.com/v1/payments', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'X-Idempotency-Key': `${orderData.id || 'pos'}-${Date.now()}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });

      const data = await resp.json();
      if (!resp.ok) {
         console.error("Mercado Pago Pix Error:", data);
         throw new Error(data.message || JSON.stringify(data) || 'Erro ao gerar Pix no Mercado Pago');
      }

      res.json({ 
        qr_code: data.point_of_interaction?.transaction_data?.qr_code,
        qr_code_base64: data.point_of_interaction?.transaction_data?.qr_code_base64,
        id: data.id 
      });
    } catch (error: any) {
      console.error('Create Pix Error:', error);
      res.status(500).json({ error: error.message });
    }
  });

  apiRouter.get('/mercado-pago/payment-status/:id', async (req, res) => {
    const { id } = req.params;
    const accessToken = req.query.accessToken as string;
    if (!accessToken) return res.status(400).json({ error: 'Access Token não fornecido.' });
    try {
      const resp = await fetch(`https://api.mercadopago.com/v1/payments/${id}`, {
        headers: { 'Authorization': `Bearer ${accessToken}` }
      });
      const data = await resp.json();
      res.json(data);
    } catch (error: any) {
      res.status(500).json({ error: 'Erro ao consultar status do pagamento.' });
    }
  });

  // API Route for Barcode Lookup
  apiRouter.get('/barcode-lookup/:code', async (req, res) => {
    try {
      const resp = await fetch(`https://world.openfoodfacts.org/api/v0/product/${req.params.code}.json`);
      const data = await resp.json();
      if (data.status === 1) {
        res.json({ name: data.product.product_name || '', description: data.product.generic_name || '', brand: data.product.brands || '', ncm: '21069090' });
      } else { res.status(404).json({ error: 'Não encontrado.' }); }
    } catch (error) { res.status(500).json({ error: 'Erro no serviço.' }); }
  });

  // API Route for Focus NFe
  apiRouter.post('/focus-nfe/emit-nfce', async (req, res) => {
    const { token, environment, nfceData, reference } = req.body;
    if (!token) return res.status(400).json({ error: 'Token não fornecido.' });
    const baseUrl = environment === 'production' ? 'https://api.focusnfe.com.br' : 'https://homologacao.focusnfe.com.br';
    try {
      const resp = await fetch(`${baseUrl}/v2/nfce?ref=${reference}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Basic ${Buffer.from(token + ':').toString('base64')}` },
        body: JSON.stringify(nfceData)
      });
      let data;
      const text = await resp.text();
      try {
        data = JSON.parse(text);
      } catch (e) {
        console.error('Focus NFe gave non-JSON response:', text);
        if (text.includes('HTTP Basic: Access denied')) {
           return res.status(401).json({ error: `Acesso negado: O token configurado é inválido. Se você mudou para o ambiente de Produção, lembre-se de configurar o token de Produção (que é diferente do token de Homologação).` });
        }
        return res.status(resp.status).json({ error: `Erro na Focus NFe: ${text.substring(0, 100)}` });
      }
      res.status(resp.status).json(data);
    } catch (error) { 
      console.error('Focus NFe API Error:', error);
      res.status(500).json({ error: `Erro na Focus NFe. ${error instanceof Error ? error.message : String(error)}` }); 
    }
  });

  apiRouter.get('/focus-nfe/consult-nfce', async (req, res) => {
    const { token, environment, reference } = req.query;
    if (!token || !reference) return res.status(400).json({ error: 'Dados incompletos.' });
    const baseUrl = (environment as string) === 'production' ? 'https://api.focusnfe.com.br' : 'https://homologacao.focusnfe.com.br';
    try {
      const resp = await fetch(`${baseUrl}/v2/nfce/${reference}`, { headers: { 'Authorization': `Basic ${Buffer.from(token + ':').toString('base64')}` } });
      let data;
      const text = await resp.text();
      try {
        data = JSON.parse(text);
      } catch (e) {
        console.error('Focus NFe consult gave non-JSON response:', text);
        if (text.includes('HTTP Basic: Access denied')) {
           return res.status(401).json({ error: `Acesso negado: O token configurado é inválido para este ambiente.` });
        }
        return res.status(resp.status).json({ error: `Erro na Focus NFe (consulta): ${text.substring(0, 100)}` });
      }
      res.status(resp.status).json(data);
    } catch (error) { res.status(500).json({ error: `Erro de consulta. ${error instanceof Error ? error.message : String(error)}` }); }
  });

  apiRouter.delete('/focus-nfe/cancel-nfce', async (req, res) => {
    const { token, environment, reference, justificativa } = req.body;
    if (!token || !reference) return res.status(400).json({ error: 'Dados incompletos.' });
    const baseUrl = environment === 'production' ? 'https://api.focusnfe.com.br' : 'https://homologacao.focusnfe.com.br';
    try {
      const resp = await fetch(`${baseUrl}/v2/nfce/${reference}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Basic ${Buffer.from(token + ':').toString('base64')}` },
        body: JSON.stringify({ justificativa: justificativa || 'Cancelamento solicitado.' })
      });
      let data;
      const text = await resp.text();
      try {
        data = JSON.parse(text);
      } catch (e) {
        console.error('Focus NFe cancel gave non-JSON response:', text);
        if (text.includes('HTTP Basic: Access denied')) {
           return res.status(401).json({ error: `Acesso negado: O token configurado é inválido para este ambiente.` });
        }
        return res.status(resp.status).json({ error: `Erro na Focus NFe (cancelamento): ${text.substring(0, 100)}` });
      }
      res.status(resp.status).json(data);
    } catch (error) { res.status(500).json({ error: `Erro ao cancelar. ${error instanceof Error ? error.message : String(error)}` }); }
  });

  apiRouter.get('/focus-nfe/backups', async (req, res) => {
    const { token, environment, cnpj } = req.query;
    if (!token || !cnpj) return res.status(400).json({ error: 'Dados incompletos.' });
    const cleanCnpj = String(cnpj).replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    if (!/^[A-Z0-9]{12}\d{2}$/.test(cleanCnpj)) {
      return res.status(400).json({ error: 'CNPJ inválido. Use 14 caracteres (letras A-Z e números nas 12 primeiras posições, e 2 dígitos finais).' });
    }
    const baseUrl = (environment as string) === 'production' ? 'https://api.focusnfe.com.br' : 'https://homologacao.focusnfe.com.br';
    try {
      const resp = await fetch(`${baseUrl}/v2/backups/${cleanCnpj}.json`, {
        headers: { 'Authorization': `Basic ${Buffer.from(token + ':').toString('base64')}` }
      });
      let data;
      const text = await resp.text();
      try {
        data = JSON.parse(text);
      } catch (e) {
        console.error('Focus NFe backups gave non-JSON response:', text);
        if (text.includes('HTTP Basic: Access denied')) {
           return res.status(401).json({ error: `Acesso negado: O token configurado é inválido para este ambiente.` });
        }
        return res.status(resp.status).json({ error: `Erro na Focus NFe (backups): ${text.substring(0, 100)}` });
      }
      res.status(resp.status).json(data);
    } catch (error) {
      console.error('Focus NFe Backup Error:', error);
      res.status(500).json({ error: `Erro ao buscar backups. ${error instanceof Error ? error.message : String(error)}` });
    }
  });

  apiRouter.get('/focus-nfe/download-backup', async (req, res) => {
    const { token, environment, path: backupPath } = req.query;
    if (!token || !backupPath) return res.status(400).json({ error: 'Dados incompletos.' });
    const baseUrl = (environment as string) === 'production' ? 'https://api.focusnfe.com.br' : 'https://homologacao.focusnfe.com.br';
    const fullUrl = `${baseUrl}${backupPath}`;
    try {
      const resp = await fetch(fullUrl, {
        headers: { 'Authorization': `Basic ${Buffer.from(token + ':').toString('base64')}` }
      });
      if (!resp.ok) {
        return res.status(resp.status).json({ error: `Erro ao baixar da Focus NFe: ${resp.statusText}` });
      }
      
      const contentType = resp.headers.get('content-type') || 'application/zip';
      const contentDisposition = resp.headers.get('content-disposition') || `attachment; filename="backup.zip"`;
      
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', contentDisposition);
      
      const buffer = await resp.arrayBuffer();
      res.send(Buffer.from(buffer));
    } catch (error) {
      console.error('Download Backup Error:', error);
      res.status(500).json({ error: `Erro ao transferir arquivo: ${error instanceof Error ? error.message : String(error)}` });
    }
  });



  // =========================
  // ECOSYSTEM BILLING ROUTES
  // =========================
  let masterMpCache: { expiresAt: number; data: { isActive: boolean; accessToken: string; publicKey: string; webhookSecret: string } } | null = null;

  const maskSecret = (val: string) => {
    if (!val) return '';
    if (val.length <= 10) return '••••••••';
    return `${val.slice(0, 8)}••••${val.slice(-4)}`;
  };

  const getMasterMpConfig = async () => {
    if (masterMpCache && Date.now() < masterMpCache.expiresAt) {
      return masterMpCache.data;
    }
    let dbRow: any = null;
    try {
      const { data } = await supabase
        .from('ecosystem_billing_config')
        .select('id, isActive, accessToken, publicKey, webhookSecret')
        .eq('id', 'master')
        .maybeSingle();
      dbRow = data;
    } catch (e) {
      console.warn('[ECO BILLING] Could not read ecosystem_billing_config:', e);
    }

    const accessToken = (dbRow?.accessToken || '').trim();
    const publicKey = (dbRow?.publicKey || '').trim();
    const webhookSecret = (dbRow?.webhookSecret || '').trim();
    const isActive = dbRow ? Boolean(dbRow.isActive) : false;

    const resolved = { isActive, accessToken, publicKey, webhookSecret };
    masterMpCache = { expiresAt: Date.now() + 30000, data: resolved };
    return resolved;
  };

  const verifyMasterAdmin = async (req: express.Request): Promise<{ email: string } | null> => {
    try {
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!token || !firebaseAppletConfig?.apiKey) return null;

      const resp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseAppletConfig.apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken: token })
        }
      );
      if (!resp.ok) return null;
      const json = await resp.json() as any;
      const user = json?.users?.[0];
      if (!user?.email || !user?.emailVerified) return null;
      if (!ALLOWED_EMAILS.includes(user.email)) return null;
      return { email: user.email };
    } catch {
      return null;
    }
  };

  const verifyAndConfirmEcosystemPayment = async (rawPaymentId: string, expectedStoreId?: string) => {
    const paymentId = String(rawPaymentId || '').replace(/\D/g, '');
    if (!paymentId) return { approved: false, status: 'invalid_id', message: 'ID de pagamento inválido.' };

    const mpConfig = await getMasterMpConfig();
    if (!mpConfig.accessToken) {
      return { approved: false, status: 'not_configured', message: 'Mercado Pago do ecossistema não configurado.' };
    }

    const mpResp = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`, {
      headers: { Authorization: `Bearer ${mpConfig.accessToken}` }
    });
    if (!mpResp.ok) {
      return { approved: false, status: 'mp_error', message: 'Não foi possível consultar o pagamento no Mercado Pago.' };
    }
    const payment = await mpResp.json() as any;

    if (payment.status !== 'approved') {
      return { approved: false, status: payment.status || 'pending', message: 'Pagamento ainda não aprovado.' };
    }

    const extRef = String(payment.external_reference || '');
    if (!extRef.startsWith('eco_')) {
      return { approved: false, status: 'not_ecosystem', message: 'Referência de pagamento inválida.' };
    }

    const refStoreId = payment.metadata?.store_id
      ? String(payment.metadata.store_id)
      : extRef.replace(/^eco_/, '').split('_')[0];

    if (!refStoreId || (expectedStoreId && refStoreId !== expectedStoreId)) {
      return { approved: false, status: 'store_mismatch', message: 'Pagamento não pertence a esta loja.' };
    }

    const { data: storeRow, error: storeErr } = await supabase
      .from('store_profiles')
      .select('id, slug, name, logoUrl, bannerUrl, address, whatsapp, isActive, createdAt, settings')
      .eq('id', refStoreId)
      .maybeSingle();

    if (storeErr || !storeRow) {
      return { approved: false, status: 'store_not_found', message: 'Loja não encontrada.' };
    }

    const parsedSettings = typeof storeRow.settings === 'string'
      ? (() => { try { return JSON.parse(storeRow.settings); } catch { return {}; } })()
      : (storeRow.settings || {});

    const billing = normalizeBillingConfig(parsedSettings.billing);
    const charge = calculateBillingCharge(billing);

    if (charge.finalAmount > 0 && Number(payment.transaction_amount || 0) + 0.05 < charge.finalAmount) {
      return { approved: false, status: 'amount_mismatch', message: 'Valor pago inferior ao valor do plano.' };
    }

    // Idempotency using single scalar field (zero history array needed)
    if (billing.lastPaymentId === paymentId) {
      return {
        approved: true,
        alreadyProcessed: true,
        status: 'approved',
        store: { ...storeRow, isActive: Boolean(storeRow.isActive), settings: parsedSettings }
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
        lastPaymentId: paymentId
      }
    };

    const { data: updatedRows, error: updateErr } = await supabase
      .from('store_profiles')
      .eq('id', storeRow.id)
      .update({
        isActive: 1,
        settings: JSON.stringify(updatedSettings)
      });

    if (updateErr) {
      console.error('[ECO BILLING] Failed updating store after payment:', updateErr);
      return { approved: false, status: 'db_error', message: 'Pagamento aprovado, mas houve erro ao renovar loja.' };
    }

    const finalStore = updatedRows?.[0]
      ? { ...updatedRows[0], isActive: true, settings: updatedSettings }
      : { ...storeRow, isActive: true, settings: updatedSettings };

    return { approved: true, status: 'approved', store: finalStore };
  };

  apiRouter.get('/ecosystem-billing/config', async (req, res) => {
    const master = await verifyMasterAdmin(req);
    if (!master) return res.status(401).json({ error: 'Acesso não autorizado.' });

    const cfg = await getMasterMpConfig();
    res.json({
      isActive: cfg.isActive,
      publicKey: cfg.publicKey,
      hasAccessToken: Boolean(cfg.accessToken),
      accessTokenPreview: maskSecret(cfg.accessToken),
      hasWebhookSecret: Boolean(cfg.webhookSecret),
      webhookSecretPreview: maskSecret(cfg.webhookSecret)
    });
  });

  apiRouter.post('/ecosystem-billing/config', async (req, res) => {
    const master = await verifyMasterAdmin(req);
    if (!master) return res.status(401).json({ error: 'Acesso não autorizado.' });

    try {
      const { isActive, accessToken, publicKey, webhookSecret } = req.body || {};
      const existing = await getMasterMpConfig();

      const nextAccessToken = typeof accessToken === 'string' && accessToken.trim()
        ? accessToken.trim()
        : existing.accessToken;
      const nextWebhookSecret = typeof webhookSecret === 'string' && webhookSecret.trim()
        ? webhookSecret.trim()
        : existing.webhookSecret;
      const nextPublicKey = typeof publicKey === 'string' ? publicKey.trim() : existing.publicKey;
      const nextIsActive = Boolean(isActive);

      const { error } = await supabase.from('ecosystem_billing_config').upsert([{
        id: 'master',
        isActive: nextIsActive ? 1 : 0,
        accessToken: nextAccessToken,
        publicKey: nextPublicKey,
        webhookSecret: nextWebhookSecret,
        updatedAt: Date.now()
      }]);

      if (error) throw error;
      masterMpCache = null;

      res.json({
        success: true,
        isActive: nextIsActive,
        publicKey: nextPublicKey,
        hasAccessToken: Boolean(nextAccessToken),
        accessTokenPreview: maskSecret(nextAccessToken),
        hasWebhookSecret: Boolean(nextWebhookSecret),
        webhookSecretPreview: maskSecret(nextWebhookSecret)
      });
    } catch (err: any) {
      console.error('[ECO BILLING] Config save error:', err);
      res.status(500).json({ error: 'Erro ao salvar configuração de cobrança.' });
    }
  });

  apiRouter.get('/ecosystem-billing/public-status/:storeId', async (req, res) => {
    const storeId = String(req.params.storeId || '').trim();
    if (!storeId || storeId.length > 128) return res.status(400).json({ error: 'ID inválido.' });

    try {
      const [mpConfig, storeRes] = await Promise.all([
        getMasterMpConfig(),
        supabase.from('store_profiles').select('id, isActive, settings').eq('id', storeId).maybeSingle()
      ]);

      if (storeRes.error || !storeRes.data) {
        return res.status(404).json({ error: 'Loja não encontrada.' });
      }

      const parsedSettings = typeof storeRes.data.settings === 'string'
        ? (() => { try { return JSON.parse(storeRes.data.settings); } catch { return {}; } })()
        : (storeRes.data.settings || {});

      res.json({
        storeId,
        isActive: Boolean(storeRes.data.isActive),
        isMasterPaymentConfigured: Boolean(mpConfig.isActive && mpConfig.accessToken),
        billing: normalizeBillingConfig(parsedSettings.billing)
      });
    } catch (err) {
      console.error('[ECO BILLING] public-status error:', err);
      res.status(500).json({ error: 'Erro ao consultar status da assinatura.' });
    }
  });

  apiRouter.post('/ecosystem-billing/create-pix', async (req, res) => {
    const storeId = String(req.body?.storeId || '').trim();
    if (!storeId || storeId.length > 128) return res.status(400).json({ error: 'Loja não identificada.' });

    try {
      const mpConfig = await getMasterMpConfig();
      if (!mpConfig.isActive || !mpConfig.accessToken) {
        return res.status(400).json({ error: 'Automação de pagamento Mercado Pago não está ativa no painel Master.' });
      }

      const { data: store, error } = await supabase
        .from('store_profiles')
        .select('id, slug, name, settings')
        .eq('id', storeId)
        .maybeSingle();

      if (error || !store) return res.status(404).json({ error: 'Loja não encontrada.' });

      const parsedSettings = typeof store.settings === 'string'
        ? (() => { try { return JSON.parse(store.settings); } catch { return {}; } })()
        : (store.settings || {});
      const billing = normalizeBillingConfig(parsedSettings.billing);
      const charge = calculateBillingCharge(billing);

      if (charge.finalAmount <= 0) {
        return res.status(400).json({ error: 'Valor da mensalidade não configurado para esta loja.' });
      }

      const host = req.get('host');
      const notificationUrl = host && !host.includes('localhost')
        ? `https://${host}/api/webhooks/ecosystem-mercadopago`
        : undefined;

      const payload = {
        transaction_amount: Number(charge.finalAmount.toFixed(2)),
        description: `Assinatura ${billing.billingCycle === 'ANNUAL' ? 'Anual' : 'Mensal'} - ${store.name}`,
        payment_method_id: 'pix',
        external_reference: `eco_${store.id}_${billing.billingCycle}_${Date.now()}`,
        notification_url: notificationUrl,
        metadata: {
          type: 'ecosystem_subscription',
          store_id: store.id,
          cycle: billing.billingCycle
        },
        payer: {
          email: `cobranca+${store.slug || store.id}@devaro.app`,
          first_name: String(store.name || 'Lojista').slice(0, 60)
        }
      };

      const resp = await fetch('https://api.mercadopago.com/v1/payments', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${mpConfig.accessToken}`,
          'X-Idempotency-Key': `eco-pix-${store.id}-${Math.floor(Date.now() / 15000)}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });

      const data = await resp.json() as any;
      if (!resp.ok) {
        console.error('[ECO BILLING] Create Pix Error:', data);
        return res.status(400).json({ error: data.message || 'Erro ao gerar PIX no Mercado Pago.' });
      }

      res.json({
        id: data.id,
        qr_code: data.point_of_interaction?.transaction_data?.qr_code,
        qr_code_base64: data.point_of_interaction?.transaction_data?.qr_code_base64,
        amount: charge.finalAmount
      });
    } catch (err: any) {
      console.error('[ECO BILLING] create-pix error:', err);
      res.status(500).json({ error: 'Erro interno ao gerar PIX da assinatura.' });
    }
  });

  apiRouter.post('/ecosystem-billing/create-preference', async (req, res) => {
    const storeId = String(req.body?.storeId || '').trim();
    const rawOrigin = typeof req.body?.returnOrigin === 'string' ? req.body.returnOrigin : '';
    if (!storeId || storeId.length > 128) return res.status(400).json({ error: 'Loja não identificada.' });

    try {
      const mpConfig = await getMasterMpConfig();
      if (!mpConfig.isActive || !mpConfig.accessToken) {
        return res.status(400).json({ error: 'Automação de pagamento Mercado Pago não está ativa no painel Master.' });
      }

      const { data: store, error } = await supabase
        .from('store_profiles')
        .select('id, slug, name, settings')
        .eq('id', storeId)
        .maybeSingle();

      if (error || !store) return res.status(404).json({ error: 'Loja não encontrada.' });

      const parsedSettings = typeof store.settings === 'string'
        ? (() => { try { return JSON.parse(store.settings); } catch { return {}; } })()
        : (store.settings || {});
      const billing = normalizeBillingConfig(parsedSettings.billing);
      const charge = calculateBillingCharge(billing);

      if (charge.finalAmount <= 0) {
        return res.status(400).json({ error: 'Valor da mensalidade não configurado para esta loja.' });
      }

      const host = req.get('host') || 'localhost:3000';
      let safeOrigin = `${req.protocol}://${host}`;
      if (rawOrigin) {
        try {
          const u = new URL(rawOrigin);
          if ((u.protocol === 'https:' || u.protocol === 'http:') && u.host === host) {
            safeOrigin = u.origin;
          }
        } catch {}
      }

      const client = new MercadoPagoConfig({ accessToken: mpConfig.accessToken });
      const preference = new Preference(client);
      const slugQuery = store.slug ? `loja=${encodeURIComponent(store.slug)}&` : '';
      const notificationUrl = !host.includes('localhost')
        ? `https://${host}/api/webhooks/ecosystem-mercadopago`
        : undefined;

      const result = await preference.create({
        body: {
          items: [{
            id: `eco_plan_${store.id}`,
            title: `Assinatura ${billing.billingCycle === 'ANNUAL' ? 'Anual' : 'Mensal'} - ${store.name}`,
            quantity: 1,
            unit_price: charge.finalAmount,
            currency_id: 'BRL'
          }],
          external_reference: `eco_${store.id}_${billing.billingCycle}_${Date.now()}`,
          notification_url: notificationUrl,
          metadata: {
            type: 'ecosystem_subscription',
            store_id: store.id,
            cycle: billing.billingCycle
          },
          back_urls: {
            success: `${safeOrigin}/?${slugQuery}billing_payment=success`,
            failure: `${safeOrigin}/?${slugQuery}billing_payment=failure`,
            pending: `${safeOrigin}/?${slugQuery}billing_payment=pending`
          },
          auto_return: 'approved' as const
        }
      });

      res.json({
        id: result.id,
        init_point: result.init_point,
        amount: charge.finalAmount
      });
    } catch (err: any) {
      console.error('[ECO BILLING] create-preference error:', err);
      res.status(500).json({ error: 'Erro ao gerar link de pagamento Mercado Pago.' });
    }
  });

  apiRouter.get('/ecosystem-billing/verify-payment/:paymentId', async (req, res) => {
    const paymentId = String(req.params.paymentId || '').trim();
    const storeId = typeof req.query.storeId === 'string' ? req.query.storeId.trim() : undefined;
    try {
      const outcome = await verifyAndConfirmEcosystemPayment(paymentId, storeId);
      res.json(outcome);
    } catch (err) {
      console.error('[ECO BILLING] verify-payment error:', err);
      res.status(500).json({ approved: false, message: 'Erro ao verificar pagamento.' });
    }
  });

  // Mercado Pago Webhook Idempotency (Bounded in-memory cache)
  const processedNotifications = new Set<string>();
  const trackNotification = (notificationId: string) => {
    if (!notificationId) return;
    if (processedNotifications.size >= 500) {
      const oldest = processedNotifications.values().next().value;
      if (oldest) processedNotifications.delete(oldest);
    }
    processedNotifications.add(notificationId);
    setTimeout(() => processedNotifications.delete(notificationId), 3600000);
  };

  apiRouter.post('/webhooks/ecosystem-mercadopago', async (req, res) => {
    try {
      const signatureHeader = req.headers['x-signature'] as string;
      const requestId = req.headers['x-request-id'] as string;
      const mpConfig = await getMasterMpConfig();

      if (mpConfig.webhookSecret && signatureHeader) {
        const parts = signatureHeader.split(',');
        const tsPart = parts.find(p => p.trim().startsWith('ts='));
        const v1Part = parts.find(p => p.trim().startsWith('v1='));
        if (tsPart && v1Part && requestId) {
          const ts = tsPart.split('=')[1]?.trim();
          const v1 = v1Part.split('=')[1]?.trim();
          const nowSec = Math.floor(Date.now() / 1000);
          if (!ts || Math.abs(nowSec - parseInt(ts, 10)) > 300) {
            return res.status(403).send('Signature expired');
          }
          const resourceId = req.body?.data?.id || req.body?.id || req.query?.['data.id'];
          if (resourceId && v1) {
            const manifest = `id:${resourceId};request-id:${requestId};ts:${ts};`;
            const computed = crypto.createHmac('sha256', mpConfig.webhookSecret).update(manifest).digest('hex');
            const bufA = Buffer.from(computed, 'hex');
            const bufB = Buffer.from(v1, 'hex');
            if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
              return res.status(403).send('Invalid signature');
            }
          }
        }
      }

      const notificationKey = requestId ? `eco_${requestId}` : (req.body?.id ? `eco_${req.body.id}` : '');
      if (notificationKey && processedNotifications.has(notificationKey)) {
        return res.status(200).send('Already processed');
      }

      const action = req.body?.action || req.body?.topic || req.query?.topic;
      const dataId = req.body?.data?.id || req.body?.id || req.query?.['data.id'] || req.query?.id;

      if (dataId && (action === 'payment.created' || action === 'payment.updated' || action === 'payment' || req.body?.type === 'payment')) {
        await verifyAndConfirmEcosystemPayment(String(dataId));
      }

      if (notificationKey) trackNotification(notificationKey);
      res.status(200).json({ status: 'success' });
    } catch (error) {
      console.error('[ECO MP WEBHOOK] Unexpected error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  /**
   * HMAC-SHA256 Signature Verification for Mercado Pago (Multi-store)
   * References: "Validate signatures" in Mercado Pago Developers documentation.
   */
  apiRouter.post('/webhooks/mercadopago/:storeId', async (req, res) => {
    const { storeId } = req.params;
    try {
      const signatureHeader = req.headers['x-signature'] as string;
      const requestId = req.headers['x-request-id'] as string;

      console.log(`[MP WEBHOOK] Notification for Store: ${storeId}. ID: ${req.body?.data?.id || req.body?.id}`);

      // Fetch the store's secret from the database
      const { data: store, error: storeError } = await supabase
        .from('store_profiles')
        .select('mercadopago_webhook_secret, dbUrl, dbAuthToken')
        .eq('id', storeId)
        .maybeSingle();

      if (storeError || !store) {
        console.error(`[MP WEBHOOK] Store ${storeId} not found or error:`, storeError);
        return res.status(404).send('Store not found');
      }

      const webhookSecret = store.mercadopago_webhook_secret;

      if (!webhookSecret) {
        console.warn(`[MP WEBHOOK] Webhook secret not configured for store ${storeId}. Skipping verification.`);
      }

      // 1. Signature Validation (Only if secret is configured)
      if (webhookSecret && signatureHeader) {
        const parts = signatureHeader.split(',');
        const tsPart = parts.find(p => p.trim().startsWith('ts='));
        const v1Part = parts.find(p => p.trim().startsWith('v1='));

        if (tsPart && v1Part && requestId) {
          const ts = tsPart.split('=')[1]?.trim();
          const v1 = v1Part.split('=')[1]?.trim();
          
          const now = Math.floor(Date.now() / 1000);
          if (!ts || Math.abs(now - parseInt(ts, 10)) > 300) {
            console.warn('[MP WEBHOOK] Signature expired');
            return res.status(403).send('Signature expired');
          }

          const resourceId = req.body?.data?.id || req.body?.id;
          if (resourceId && v1) {
            const manifest = `id:${resourceId};request-id:${requestId};ts:${ts};`;
            const computedSignature = crypto
              .createHmac('sha256', webhookSecret)
              .update(manifest)
              .digest('hex');

            const bufA = Buffer.from(computedSignature, 'hex');
            const bufB = Buffer.from(v1, 'hex');
            const isValid = bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);

            if (!isValid) {
              console.warn(`[MP WEBHOOK] Invalid signature for Store: ${storeId}, Resource: ${resourceId}`);
              return res.status(403).send('Invalid signature');
            }
          }
        }
      }

      // 2. Idempotency Check
      const notificationId = req.headers['x-request-id'] as string || req.body.id;
      if (notificationId && processedNotifications.has(notificationId)) {
        return res.status(200).send('Already processed');
      }

      // 3. Process the Notification
      const action = req.body.action || req.body.topic;
      const dataId = req.body.data?.id || req.body.id;

      console.log(`[MP WEBHOOK] Validated for Store ${storeId}. Action: ${action}, Data ID: ${dataId}`);

      if ((action === 'payment.created' || action === 'payment.updated' || req.body.topic === 'payment') && store.dbUrl) {
         console.log(`[MP WEBHOOK] Store ${storeId} payment update needed for ${dataId}`);
      }

      if (notificationId) {
        trackNotification(notificationId);
      }

      res.status(200).json({ status: 'success' });

    } catch (error) {
      console.error('[MP WEBHOOK] Unexpected error:', error);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Catch-all for API router to log 404s within the API prefix (kept last!)
  apiRouter.all('*all', (req, res) => {
    console.log(`[API 404] No match for: ${req.method} ${req.url}`);
    res.status(404).json({ 
      error: 'Endpoint de API não encontrado.',
      method: req.method,
      path: req.url,
      fullPath: `/api${req.url}`
    });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    console.log('Initializing Vite...');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use((req, res, next) => {
      if (req.method === 'GET' && (req.path === '/' || req.path === '/index.html' || req.headers.accept?.includes('text/html'))) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
      }
      next();
    });
    app.use(vite.middlewares);
    console.log('Vite integrated.');
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    // SPA Fallback
    app.get('*all', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer().catch(err => {
  console.error('SERVER CRASH AT STARTUP:', err);
  // Still listen on port 3000 to avoid "Please wait" hang even if it just shows an error
  const emergencyApp = express();
  emergencyApp.get('*all', (req, res) => res.send('Server failed to start. Check logs.'));
  emergencyApp.listen(3000, '0.0.0.0');
});
