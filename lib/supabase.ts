
// import { createClient } from '@libsql/client/http'; // REMOVED to avoid fetch polyfill issues

// ATENÇÃO: Este arquivo simula o cliente do Supabase mas utiliza TURSO (LibSQL) diretamente via fetch nativo.
// A variável 'supabase' exportada é na verdade um cliente Turso customizado.
// Isso permite manter a compatibilidade com o código existente sem reescrever tudo.

const DEFAULT_TURSO_URL = 'https://produtodevaro-auricleciorocha30-byte.aws-us-east-1.turso.io';
const DEFAULT_TURSO_AUTH_TOKEN = 'eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9.eyJhIjoicnciLCJpYXQiOjE3NzIxMzYwOTMsImlkIjoiMDE5YzliNzctZGMwMS03MmIwLWFmYWItYWRlOGY0MjM5YTBjIiwicmlkIjoiYTQyYjFmY2EtYjc0YS00MGMwLTk3M2QtODlmNmFlMTBkYzFiIn0.A7LAbG4yZ70-XPczvHXgaVUm2t_rJuTlsMpefd86FVprMb50rPZU5aICZdVvQvXpdnwOiav_nNMRCOOmi2cQDQ';

const getTursoUrl = () =>
  typeof window !== 'undefined'
    ? localStorage.getItem('master_db_url') || DEFAULT_TURSO_URL
    : DEFAULT_TURSO_URL;
const getTursoAuthToken = () =>
  typeof window !== 'undefined'
    ? localStorage.getItem('master_db_token') || DEFAULT_TURSO_AUTH_TOKEN
    : DEFAULT_TURSO_AUTH_TOKEN;

// Native fetch implementation to avoid library side effects
async function executeSql(sql: string, args: any[] = []) {
  // Ensure URL uses https:// instead of libsql://
  let httpUrl = getTursoUrl().trim();
  if (httpUrl.startsWith('libsql://')) {
      httpUrl = httpUrl.replace(/^libsql:\/\//, 'https://');
  } else if (!httpUrl.startsWith('http://') && !httpUrl.startsWith('https://')) {
      httpUrl = 'https://' + httpUrl;
  }
  httpUrl = httpUrl.replace(/\/$/, '');

  const authToken = getTursoAuthToken();

  // Sanitize args for SQLite (convert booleans to ints, etc if needed)
  const sanitizedArgs = args.map(arg => {
    if (typeof arg === 'boolean') return arg ? 1 : 0;
    return arg;
  });

  try {
    const response = await fetch(httpUrl, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${authToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        statements: [
          {
            q: sql,
            params: sanitizedArgs
          }
        ]
      })
    });

    if (!response.ok) {
      const text = await response.text();
      console.error(`Turso Main DB HTTP Error: ${response.status} ${text}`);
      throw new Error(`Turso HTTP Error ${response.status}: ${text}`);
    }

    const json = await response.json();
    
    // Check for array response (batch results)
    if (!Array.isArray(json)) {
      console.error("Turso Main DB Error: Invalid response format", json);
      throw new Error("Invalid response format from Turso");
    }

    const result = json[0];
    
    if (result.error) {
      const errorMessage = typeof result.error === 'string' ? result.error : (result.error.message || JSON.stringify(result.error));
      console.error("Turso Main DB Query Error:", errorMessage, result);
      throw new Error(errorMessage);
    }

    // Handle empty results (e.g. INSERT/UPDATE without RETURNING)
    if (!result.results) {
        return { rows: [] };
    }

    // Map rows (arrays) to objects using columns
    const { columns, rows } = result.results;
    if (!rows || !columns) {
        return { rows: [] };
    }

    const mappedRows = rows.map((row: any[]) => {
      const obj: any = {};
      columns.forEach((col: string, index: number) => {
        obj[col] = row[index];
      });
      return obj;
    });

    return { rows: mappedRows };

  } catch (err: any) {
    console.error("Turso Main DB Execute Error:", {
        message: err.message,
        stack: err.stack,
        url: httpUrl
    });
    if (err.message === 'Failed to fetch' || err.message.includes('NetworkError')) {
        throw new Error(`Falha de conexão com o banco de dados principal (${httpUrl}). Verifique a URL e sua conexão com a internet.`);
    }
    throw err;
  }
}

const client = {
  execute: async (stmt: string | { sql: string, args: any[] }) => {
    if (typeof stmt === 'string') {
      return executeSql(stmt, []);
    } else {
      return executeSql(stmt.sql, stmt.args);
    }
  }
};

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS store_profiles (
    id TEXT PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    logoUrl TEXT,
    bannerUrl TEXT,
    address TEXT,
    whatsapp TEXT,
    isActive INTEGER DEFAULT 1,
    createdAt INTEGER,
    settings TEXT,
    dbUrl TEXT,
    dbAuthToken TEXT,
    mercadopago_webhook_secret TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS ecosystem_billing_config (
    id TEXT PRIMARY KEY,
    isActive INTEGER DEFAULT 0,
    accessToken TEXT,
    publicKey TEXT,
    webhookSecret TEXT,
    updatedAt INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    store_id TEXT,
    name TEXT NOT NULL,
    UNIQUE(store_id, name)
  )`,
  `CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    store_id TEXT,
    name TEXT NOT NULL,
    description TEXT,
    price REAL,
    category TEXT,
    imageUrl TEXT,
    imageUrl2 TEXT,
    isActive INTEGER DEFAULT 1,
    featuredDay INTEGER,
    isByWeight INTEGER DEFAULT 0,
    barcode TEXT,
    stock REAL,
    showInMenu INTEGER DEFAULT 1,
    fractions INTEGER,
    units INTEGER,
    fractionPrice REAL,
    ncm TEXT,
    cfop TEXT,
    icms_situacao_tributaria TEXT,
    ibs_cbs_situacao_tributaria TEXT,
    ibs_cbs_classificacao_tributaria TEXT,
    complements TEXT,
    isCombo INTEGER DEFAULT 0,
    comboItems TEXT,
    costPrice REAL DEFAULT 0,
    featuredDays TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS waitstaff (
    id TEXT PRIMARY KEY,
    store_id TEXT,
    name TEXT NOT NULL,
    password TEXT NOT NULL,
    role TEXT NOT NULL,
    phone TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    store_id TEXT,
    displayId TEXT,
    type TEXT,
    tableNumber TEXT,
    customerName TEXT,
    customerPhone TEXT,
    customerId TEXT,
    items TEXT,
    status TEXT,
    total REAL,
    deliveryFee REAL,
    createdAt INTEGER,
    paymentMethod TEXT,
    deliveryAddress TEXT,
    referencePoint TEXT,
    notes TEXT,
    changeFor REAL,
    waitstaffName TEXT,
    couponApplied TEXT,
    discountAmount REAL,
    deliveryDriverId TEXT,
    paymentDetails TEXT,
    isSynced INTEGER DEFAULT 0,
    originAddress TEXT,
    session_id TEXT,
    serviceFee REAL,
    stockDeducted INTEGER DEFAULT 1,
    customerCpf TEXT,
    updatedAt INTEGER,
    hasReturn INTEGER DEFAULT 0,
    returnStatus TEXT,
    scheduledTime TEXT,
    cardFee REAL,
    installments INTEGER,
    nfce_reference TEXT,
    nfce_status TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS cash_movements (
    id TEXT PRIMARY KEY,
    store_id TEXT,
    type TEXT,
    amount REAL,
    description TEXT,
    waitstaffName TEXT,
    createdAt INTEGER,
    session_id TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS register_sessions (
    id TEXT PRIMARY KEY,
    store_id TEXT,
    waitstaff_id TEXT,
    waitstaff_name TEXT,
    opened_at INTEGER,
    closed_at INTEGER,
    initial_amount REAL,
    closed_amount REAL,
    status TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS customers (
    id TEXT PRIMARY KEY,
    store_id TEXT,
    name TEXT NOT NULL,
    phone TEXT,
    cpf TEXT,
    address TEXT,
    referencePoint TEXT,
    birth_date TEXT,
    last_order_at TEXT,
    points INTEGER DEFAULT 0,
    isLoyaltyParticipant INTEGER DEFAULT 1,
    createdAt INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS driver_locations (
    id TEXT PRIMARY KEY,
    store_id TEXT,
    driver_id TEXT,
    driver_name TEXT,
    latitude REAL,
    longitude REAL,
    accuracy REAL,
    speed REAL,
    heading REAL,
    is_tracking INTEGER DEFAULT 1,
    updated_at INTEGER
  )`,
];

const INDEX_STATEMENTS = [
  `CREATE INDEX IF NOT EXISTS idx_orders_store_updated ON orders(store_id, updatedAt)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_store_created ON orders(store_id, createdAt)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_store_status ON orders(store_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_store_driver ON orders(store_id, deliveryDriverId)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_store_session ON orders(store_id, session_id)`,
  `CREATE INDEX IF NOT EXISTS idx_products_store_id ON products(store_id)`,
  `CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode)`,
  `CREATE INDEX IF NOT EXISTS idx_products_category ON products(category)`,
  `CREATE INDEX IF NOT EXISTS idx_customers_store_id ON customers(store_id)`,
  `CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name)`,
  `CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone)`,
  `CREATE INDEX IF NOT EXISTS idx_customers_cpf ON customers(cpf)`,
  `CREATE INDEX IF NOT EXISTS idx_waitstaff_store_id ON waitstaff(store_id)`,
  `CREATE INDEX IF NOT EXISTS idx_categories_store_id ON categories(store_id)`,
  `CREATE INDEX IF NOT EXISTS idx_cash_movements_store_id ON cash_movements(store_id)`,
  `CREATE INDEX IF NOT EXISTS idx_cash_movements_store_created ON cash_movements(store_id, createdAt)`,
  `CREATE INDEX IF NOT EXISTS idx_register_sessions_store_opened ON register_sessions(store_id, opened_at)`,
  `CREATE INDEX IF NOT EXISTS idx_register_sessions_store_status ON register_sessions(store_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_driver_locations_store_driver ON driver_locations(store_id, driver_id)`
];


const TABLE_COLUMNS: { [key: string]: string[] } = {
  store_profiles: [
    'id', 'slug', 'name', 'logoUrl', 'bannerUrl', 'address', 'whatsapp', 
    'isActive', 'createdAt', 'settings', 'dbUrl', 'dbAuthToken', 'mercadopago_webhook_secret'
  ],
  ecosystem_billing_config: [
    'id', 'isActive', 'accessToken', 'publicKey', 'webhookSecret', 'updatedAt'
  ],
  categories: [
    'id', 'store_id', 'name'
  ],
  products: [
    'id', 'store_id', 'name', 'description', 'price', 'category', 'imageUrl', 'imageUrl2',
    'isActive', 'featuredDay', 'isByWeight', 'barcode', 'stock', 'showInMenu',
    'fractions', 'units', 'fractionPrice', 'ncm', 'cfop', 'icms_situacao_tributaria',
    'ibs_cbs_situacao_tributaria', 'ibs_cbs_classificacao_tributaria', 'complements',
    'isCombo', 'comboItems', 'costPrice', 'featuredDays'
  ],
  waitstaff: [
    'id', 'store_id', 'name', 'password', 'role', 'phone'
  ],
  orders: [
    'id', 'store_id', 'displayId', 'type', 'tableNumber', 'customerName', 'customerPhone',
    'customerId', 'items', 'status', 'total', 'deliveryFee', 'createdAt', 'paymentMethod',
    'deliveryAddress', 'referencePoint', 'notes', 'changeFor', 'waitstaffName', 'couponApplied',
    'discountAmount', 'deliveryDriverId', 'paymentDetails', 'isSynced', 'originAddress',
    'session_id', 'serviceFee', 'stockDeducted', 'customerCpf', 'updatedAt', 'hasReturn', 'returnStatus',
    'scheduledTime', 'cardFee', 'installments', 'nfce_reference', 'nfce_status'
  ],
  cash_movements: [
    'id', 'store_id', 'type', 'amount', 'description', 'waitstaffName', 'createdAt', 'session_id'
  ],
  register_sessions: [
    'id', 'store_id', 'waitstaff_id', 'waitstaff_name', 'opened_at', 'closed_at',
    'initial_amount', 'closed_amount', 'status'
  ],
  customers: [
    'id', 'store_id', 'name', 'phone', 'cpf', 'address', 'referencePoint', 'birth_date', 'last_order_at',
    'points', 'isLoyaltyParticipant', 'createdAt'
  ],
  driver_locations: [
    'id', 'store_id', 'driver_id', 'driver_name', 'latitude', 'longitude', 'accuracy', 'speed', 'heading', 'is_tracking', 'updated_at'
  ]
};

let schemaInitializedVersion = '';
const CURRENT_SCHEMA_VERSION = 'v10';
let initializationPromise: Promise<void> | null = null;
const MAIN_SCHEMA_CACHE_KEY = `turso_schema_main_${CURRENT_SCHEMA_VERSION}`;

const STORE_MIGRATION_COLUMNS: Record<string, [string, string][]> = {
  orders: [
    ['deliveryDriverId', 'TEXT'],
    ['paymentDetails', 'TEXT'],
    ['isSynced', 'INTEGER DEFAULT 0'],
    ['session_id', 'TEXT'],
    ['stockDeducted', 'INTEGER DEFAULT 1'],
    ['referencePoint', 'TEXT'],
    ['originAddress', 'TEXT'],
    ['displayId', 'TEXT'],
    ['customerId', 'TEXT'],
    ['deliveryFee', 'REAL'],
    ['serviceFee', 'REAL'],
    ['customerCpf', 'TEXT'],
    ['updatedAt', 'INTEGER'],
    ['hasReturn', 'INTEGER DEFAULT 0'],
    ['returnStatus', 'TEXT'],
    ['scheduledTime', 'TEXT'],
    ['cardFee', 'REAL'],
    ['installments', 'INTEGER'],
    ['nfce_reference', 'TEXT'],
    ['nfce_status', 'TEXT'],
  ],
  products: [
    ['stock', 'REAL'],
    ['costPrice', 'REAL DEFAULT 0'],
    ['showInMenu', 'INTEGER DEFAULT 1'],
    ['fractions', 'INTEGER'],
    ['units', 'INTEGER'],
    ['fractionPrice', 'REAL'],
    ['ncm', 'TEXT'],
    ['cfop', 'TEXT'],
    ['icms_situacao_tributaria', 'TEXT'],
    ['ibs_cbs_situacao_tributaria', 'TEXT'],
    ['ibs_cbs_classificacao_tributaria', 'TEXT'],
    ['complements', 'TEXT'],
    ['isCombo', 'INTEGER DEFAULT 0'],
    ['comboItems', 'TEXT'],
    ['featuredDays', 'TEXT'],
    ['imageUrl2', 'TEXT'],
  ],
  cash_movements: [['session_id', 'TEXT']],
  waitstaff: [['phone', 'TEXT']],
  customers: [
    ['cpf', 'TEXT'],
    ['address', 'TEXT'],
    ['referencePoint', 'TEXT'],
    ['birth_date', 'TEXT'],
    ['last_order_at', 'TEXT'],
  ],
};

function getHttpUrl(url: string): string {
  let httpUrl = url.trim();
  if (httpUrl.startsWith('libsql://')) {
    httpUrl = httpUrl.replace(/^libsql:\/\//, 'https://');
  } else if (!httpUrl.startsWith('http://') && !httpUrl.startsWith('https://')) {
    httpUrl = 'https://' + httpUrl;
  }
  return httpUrl.replace(/\/$/, '');
}

async function executeRawBatch(url: string, token: string, statements: { q: string; params?: any[] }[]) {
  if (statements.length === 0) return [];
  const httpUrl = getHttpUrl(url);
  const cleanToken = token ? token.trim() : '';
  const response = await fetch(httpUrl, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${cleanToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      statements: statements.map(s => ({
        q: s.q,
        params: (s.params || []).map(arg => (typeof arg === 'boolean' ? (arg ? 1 : 0) : arg)),
      })),
    }),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Turso HTTP Error ${response.status}: ${text}`);
  }
  const json = await response.json();
  if (!Array.isArray(json)) throw new Error('Invalid response format from Turso');
  return json;
}

function getColumnNamesFromResult(resItem: any): string[] {
  const rows = resItem?.results?.rows;
  const cols = resItem?.results?.columns;
  if (!rows || !cols) return [];
  const nameIdx = cols.indexOf('name');
  if (nameIdx === -1) return [];
  return rows.map((r: any[]) => String(r[nameIdx]));
}

async function runSchemaMigration(url: string, token: string, includeMainTables: boolean) {
  const createStmts = SCHEMA_STATEMENTS
    .filter(s => includeMainTables || (!s.includes('CREATE TABLE IF NOT EXISTS store_profiles') && !s.includes('CREATE TABLE IF NOT EXISTS ecosystem_billing_config')))
    .map(q => ({ q }));
  await executeRawBatch(url, token, createStmts);

  const migrationMap: Record<string, [string, string][]> = includeMainTables
    ? {
        store_profiles: [
          ['bannerUrl', 'TEXT'],
          ['dbUrl', 'TEXT'],
          ['dbAuthToken', 'TEXT'],
          ['mercadopago_webhook_secret', 'TEXT'],
        ],
        ...STORE_MIGRATION_COLUMNS,
      }
    : STORE_MIGRATION_COLUMNS;

  const tables = Object.keys(migrationMap);
  const pragmaResults = await executeRawBatch(
    url,
    token,
    tables.map(t => ({ q: `PRAGMA table_info(${t})` }))
  );

  const alterStmts: { q: string }[] = [];
  tables.forEach((table, idx) => {
    const existingCols = getColumnNamesFromResult(pragmaResults[idx]);
    if (existingCols.length === 0) return;
    for (const [col, colDef] of migrationMap[table]) {
      if (!existingCols.includes(col)) {
        alterStmts.push({ q: `ALTER TABLE ${table} ADD COLUMN ${col} ${colDef}` });
      }
    }
  });

  if (alterStmts.length > 0) {
    // Run sequentially or ignoring duplicate column errors gracefully
    for (const stmt of alterStmts) {
      try {
        await executeRawBatch(url, token, [stmt]);
      } catch (e) {
        console.warn('Migration column warning:', e);
      }
    }
  }

  await executeRawBatch(
    url,
    token,
    INDEX_STATEMENTS.map(q => ({ q }))
  );
}

async function ensureSchema() {
  if (schemaInitializedVersion === CURRENT_SCHEMA_VERSION) return;
  try {
    if (typeof window !== 'undefined' && localStorage.getItem(MAIN_SCHEMA_CACHE_KEY) === '1') {
      schemaInitializedVersion = CURRENT_SCHEMA_VERSION;
      return;
    }
  } catch {}
  if (initializationPromise) return initializationPromise;

  initializationPromise = (async () => {
    try {
      await runSchemaMigration(getTursoUrl(), getTursoAuthToken(), true);
      schemaInitializedVersion = CURRENT_SCHEMA_VERSION;
      try {
        if (typeof window !== 'undefined') {
          localStorage.setItem(MAIN_SCHEMA_CACHE_KEY, '1');
        }
      } catch {}
    } catch (err) {
      console.error("Erro no Turso Schema:", err);
      initializationPromise = null;
      throw err;
    }
  })();
  return initializationPromise;
}

class TursoBridge {
  private tableName: string = '';
  private queries: string[] = [];
  private params: any[] = [];
  private limitCount: number | null = null;
  private orderCol: string | null = null;
  private orderDir: 'ASC' | 'DESC' = 'ASC';
  
  // Dynamic Connection State
  private static storeDbUrl: string | null = null;
  private static storeDbToken: string | null = null;
  private static SCHEMA_VERSION = CURRENT_SCHEMA_VERSION;
  private static initializedStores = new Set<string>();
  private static initializationPromises = new Map<string, Promise<void>>();

  private static isStoreSchemaCached(initKey: string): boolean {
      if (TursoBridge.initializedStores.has(initKey)) return true;
      try {
          if (typeof window !== 'undefined' && localStorage.getItem(`turso_schema_store_${initKey}`) === '1') {
              TursoBridge.initializedStores.add(initKey);
              return true;
          }
      } catch {}
      return false;
  }

  private static markStoreSchemaCached(initKey: string) {
      TursoBridge.initializedStores.add(initKey);
      try {
          if (typeof window !== 'undefined') {
              localStorage.setItem(`turso_schema_store_${initKey}`, '1');
          }
      } catch {}
  }

  static connectToStore(url: string, token: string) {
      TursoBridge.storeDbUrl = url;
      TursoBridge.storeDbToken = token;

      const initKey = url + TursoBridge.SCHEMA_VERSION;
      if (TursoBridge.isStoreSchemaCached(initKey)) return;

      if (!TursoBridge.initializationPromises.has(initKey)) {
          const instance = new TursoBridge();
          TursoBridge.initializationPromises.set(initKey, instance.ensureStoreSchema(url, token));
      }
      
      TursoBridge.initializationPromises.get(initKey)?.then(() => {
          TursoBridge.markStoreSchemaCached(initKey);
          TursoBridge.initializationPromises.delete(initKey);
      }).catch(err => {
          console.error("Falha ao inicializar schema da loja:", err);
          TursoBridge.initializationPromises.delete(initKey);
      });
  }

  static disconnectStore() {
      TursoBridge.storeDbUrl = null;
      TursoBridge.storeDbToken = null;
  }

  private async ensureStoreSchema(url: string, token: string) {
      try {
          await runSchemaMigration(url, token, false);
      } catch (err) {
          console.error("Erro ao criar schema na loja:", err);
          throw err;
      }
  }

  from(table: string) {
    const instance = new TursoBridge();
    instance.tableName = table;
    return instance;
  }
  
  // ... (rest of methods)

  private async executeQuery(sql: string, args: any[]) {
      const useStoreDb = TursoBridge.storeDbUrl && TursoBridge.storeDbToken && this.tableName !== 'store_profiles' && this.tableName !== 'ecosystem_billing_config';
      
      const targetUrl = useStoreDb ? TursoBridge.storeDbUrl! : getTursoUrl();
      const targetToken = useStoreDb ? TursoBridge.storeDbToken! : getTursoAuthToken();

      const initKey = targetUrl + TursoBridge.SCHEMA_VERSION;
      if (useStoreDb && !TursoBridge.isStoreSchemaCached(initKey)) {
          if (!TursoBridge.initializationPromises.has(initKey)) {
              TursoBridge.initializationPromises.set(initKey, this.ensureStoreSchema(targetUrl, targetToken));
          }
          try {
              await TursoBridge.initializationPromises.get(initKey);
              TursoBridge.markStoreSchemaCached(initKey);
          } catch (e) {
              console.error("Falha na inicialização do schema da loja", e);
          } finally {
              TursoBridge.initializationPromises.delete(initKey);
          }
      }

      return this.executeSqlCustom(targetUrl, targetToken, sql, args);
  }

  private async executeSqlCustom(url: string, token: string, sql: string, args: any[] = []) {
      if (!url) {
          console.error("Turso Error: URL is missing");
          throw new Error("Database URL is missing");
      }

      // Ensure URL uses https:// instead of libsql:// for fetch compatibility
      let httpUrl = url.trim();
      if (httpUrl.startsWith('libsql://')) {
          httpUrl = httpUrl.replace(/^libsql:\/\//, 'https://');
      } else if (!httpUrl.startsWith('http://') && !httpUrl.startsWith('https://')) {
          httpUrl = 'https://' + httpUrl;
      }
      
      // Remove trailing slash if present
      httpUrl = httpUrl.replace(/\/$/, '');

      const cleanToken = token ? token.trim() : '';

      // Sanitize args for SQLite
      const sanitizedArgs = args.map(arg => {
        if (typeof arg === 'boolean') return arg ? 1 : 0;
        return arg;
      });
    
      try {
        const response = await fetch(httpUrl, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${cleanToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            statements: [
              {
                q: sql,
                params: sanitizedArgs
              }
            ]
          })
        });
    
        if (!response.ok) {
          const text = await response.text();
          console.error(`Turso HTTP Error: ${response.status} ${response.statusText} - ${text}`);
          throw new Error(`Turso HTTP Error ${response.status}: ${text}`);
        }
    
        const json = await response.json();
        
        if (!Array.isArray(json)) {
            console.error("Turso Error: Invalid response format", json);
            throw new Error("Invalid response format from Turso");
        }
    
        const result = json[0];
        if (result.error) {
            const errorMessage = typeof result.error === 'string' ? result.error : (result.error.message || JSON.stringify(result.error));
            console.error("Turso Query Error:", errorMessage, result);
            throw new Error(errorMessage);
        }
    
        if (!result.results) return { rows: [] };
    
        const { columns, rows } = result.results;
        if (!rows || !columns) return { rows: [] };
    
        const mappedRows = rows.map((row: any[]) => {
          const obj: any = {};
          columns.forEach((col: string, index: number) => {
            obj[col] = row[index];
          });
          return obj;
        });
    
        return { rows: mappedRows };
    
      } catch (err: any) {
        console.error("Turso Execute Error Details:", {
            url: httpUrl,
            message: err.message,
            stack: err.stack
        });
        if (err.message === 'Failed to fetch' || err.message.includes('NetworkError')) {
            throw new Error(`Falha de conexão com o banco de dados (${httpUrl}). Verifique a URL e sua conexão com a internet.`);
        }
        throw err;
      }
  }

  private selectCols: string = '*';

  select(columns: string = '*') {
    this.selectCols = columns;
    return this;
  }

  is(column: string, value: null) {
    if (value === null) {
      this.queries.push(`${column} IS NULL`);
    } else {
      this.queries.push(`${column} IS ?`);
      this.params.push(value);
    }
    return this;
  }

  eq(column: string, value: any) {
    if (value === undefined || value === null) return this;
    this.queries.push(`${column} = ?`);
    this.params.push(value);
    return this;
  }

  neq(column: string, value: any) {
    if (value === undefined || value === null) return this;
    this.queries.push(`${column} != ?`);
    this.params.push(value);
    return this;
  }

  gte(column: string, value: any) {
    if (value === undefined || value === null) return this;
    this.queries.push(`${column} >= ?`);
    this.params.push(value);
    return this;
  }

  lte(column: string, value: any) {
    if (value === undefined || value === null) return this;
    this.queries.push(`${column} <= ?`);
    this.params.push(value);
    return this;
  }

  gt(column: string, value: any) {
    if (value === undefined || value === null) return this;
    this.queries.push(`${column} > ?`);
    this.params.push(value);
    return this;
  }

  lt(column: string, value: any) {
    if (value === undefined || value === null) return this;
    this.queries.push(`${column} < ?`);
    this.params.push(value);
    return this;
  }

  in(column: string, values: any[]) {
    if (!values || values.length === 0) return this;
    const placeholders = values.map(() => '?').join(', ');
    this.queries.push(`${column} IN (${placeholders})`);
    this.params.push(...values);
    return this;
  }

  or(clause: string) {
    if (!clause) return this;
    const parts = clause.split(',');
    const subQueries: string[] = [];
    
    parts.forEach(part => {
      const match = part.trim().split('.');
      if (match.length >= 3) {
        const column = match[0];
        const operator = match[1];
        let val = match.slice(2).join('.');
        
        if (val.startsWith('%')) val = val.substring(1);
        if (val.endsWith('%')) val = val.substring(0, val.length - 1);
        
        if (operator === 'ilike' || operator === 'like') {
          subQueries.push(`${column} LIKE ?`);
          this.params.push(`%${val}%`);
        } else if (operator === 'eq') {
          subQueries.push(`${column} = ?`);
          this.params.push(val);
        }
      }
    });
    
    if (subQueries.length > 0) {
      this.queries.push(`(${subQueries.join(' OR ')})`);
    }
    return this;
  }

  order(column: string, config: { ascending: boolean } = { ascending: true }) {
    this.orderCol = column;
    this.orderDir = config.ascending ? 'ASC' : 'DESC';
    return this;
  }

  limit(count: number) {
    this.limitCount = count;
    return this;
  }

  async then(onfulfilled?: (value: any) => any, onrejected?: (reason: any) => any) {
    try {
      // Only ensure schema on Main DB or if we are on Main DB
      if (this.tableName === 'store_profiles' || this.tableName === 'ecosystem_billing_config') {
          await ensureSchema().catch(err => console.warn('Non-fatal schema check warning:', err));
      }
      return this.get().then(onfulfilled, onrejected);
    } catch (err) {
      if (onrejected) return onrejected(err);
      throw err;
    }
  }

  async single() {
    this.limitCount = 1;
    if (this.tableName === 'store_profiles' || this.tableName === 'ecosystem_billing_config') {
      await ensureSchema().catch(err => console.warn('Non-fatal schema check warning:', err));
    }
    const { data, error } = await this.get();
    if (error) return { data: null, error };
    if (!data || data.length === 0) return { data: null, error: { message: "Row not found" } };
    return { data: data[0], error: null };
  }

  async maybeSingle() {
    this.limitCount = 1;
    if (this.tableName === 'store_profiles' || this.tableName === 'ecosystem_billing_config') {
      await ensureSchema().catch(err => console.warn('Non-fatal schema check warning:', err));
    }
    const { data, error } = await this.get();
    if (error) return { data: null, error };
    return { data: data && data.length > 0 ? data[0] : null, error: null };
  }

  private async get() {
    try {
      let queryStr = `SELECT ${this.selectCols} FROM ${this.tableName}`;
      if (this.queries.length > 0) {
        queryStr += ` WHERE ${this.queries.join(' AND ')}`;
      }
      if (this.orderCol) {
        queryStr += ` ORDER BY ${this.orderCol} ${this.orderDir}`;
      }
      if (this.limitCount) {
        queryStr += ` LIMIT ${this.limitCount}`;
      }
      
      const result = await this.executeQuery(queryStr, this.params);
      
      // Parse JSON columns and boolean integers
      const rows = result.rows.map(row => {
        const processedRow: any = { ...row };
        
        if (this.tableName === 'store_profiles' && typeof processedRow.settings === 'string') {
          try { processedRow.settings = JSON.parse(processedRow.settings); } catch (e) {}
        }
        if (this.tableName === 'products' && typeof processedRow.complements === 'string') {
          try { processedRow.complements = JSON.parse(processedRow.complements); } catch (e) {}
        }
        if (this.tableName === 'products' && typeof processedRow.comboItems === 'string') {
          try { processedRow.comboItems = JSON.parse(processedRow.comboItems); } catch (e) {}
        }
        if (this.tableName === 'products' && typeof processedRow.featuredDays === 'string') {
          try { processedRow.featuredDays = JSON.parse(processedRow.featuredDays); } catch (e) {}
        }
        if (this.tableName === 'orders' && typeof processedRow.items === 'string') {
          try { processedRow.items = JSON.parse(processedRow.items); } catch (e) {}
        }

        if (this.tableName === 'store_profiles' || this.tableName === 'ecosystem_billing_config') {
             processedRow.isActive = Boolean(processedRow.isActive);
        }
        if (this.tableName === 'products') {
             processedRow.isActive = Boolean(processedRow.isActive);
             processedRow.isByWeight = Boolean(processedRow.isByWeight);
             processedRow.showInMenu = Boolean(processedRow.showInMenu ?? 1);
             processedRow.costPrice = Number(processedRow.costPrice || 0);
        }
        if (this.tableName === 'orders') {
             processedRow.isSynced = Boolean(processedRow.isSynced);
             processedRow.stockDeducted = Boolean(processedRow.stockDeducted ?? 1);
             processedRow.hasReturn = Boolean(processedRow.hasReturn);
        }
        if (this.tableName === 'customers') {
             processedRow.isLoyaltyParticipant = Boolean(processedRow.isLoyaltyParticipant ?? 1);
        }

        return processedRow;
      });

      return { data: rows, error: null };
    } catch (err: any) {
      console.error("Turso Get Error:", err);
      return { data: null, error: err };
    }
  }

  async insert(values: any[]) {
    await ensureSchema();
    try {
      const results = [];
      for (const val of values) {
        const valCopy = { ...val };
        if (this.tableName === 'orders') valCopy.updatedAt = Date.now();

        if (!valCopy.id && (['store_profiles', 'waitstaff', 'products', 'customers', 'cash_movements', 'register_sessions'].includes(this.tableName))) {
             valCopy.id = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : Math.random().toString(36).substr(2, 9);
        }

        if (this.tableName === 'products' && valCopy.isactive !== undefined && valCopy.isActive === undefined) {
          valCopy.isActive = valCopy.isactive;
        }

        // Filter and sanitize object keys based on allowed columns in the table definition
        const allowedColumns = TABLE_COLUMNS[this.tableName];
        if (allowedColumns) {
          for (const key of Object.keys(valCopy)) {
            if (!allowedColumns.includes(key)) {
              delete valCopy[key];
            }
          }
        }

        if (this.tableName === 'store_profiles' && valCopy.settings && typeof valCopy.settings === 'object') {
             valCopy.settings = JSON.stringify(valCopy.settings);
        }
        if (this.tableName === 'orders' && valCopy.items && typeof valCopy.items === 'object') {
             valCopy.items = JSON.stringify(valCopy.items);
        }
        if (this.tableName === 'products' && valCopy.complements && typeof valCopy.complements === 'object') {
             valCopy.complements = JSON.stringify(valCopy.complements);
        }
        if (this.tableName === 'products' && valCopy.comboItems && typeof valCopy.comboItems === 'object') {
             valCopy.comboItems = JSON.stringify(valCopy.comboItems);
        }
        if (this.tableName === 'products' && valCopy.featuredDays && typeof valCopy.featuredDays === 'object') {
             valCopy.featuredDays = JSON.stringify(valCopy.featuredDays);
        }
        if (this.tableName === 'products' && typeof valCopy.isCombo === 'boolean') {
             valCopy.isCombo = valCopy.isCombo ? 1 : 0;
        }

        if (typeof valCopy.isActive === 'boolean') valCopy.isActive = valCopy.isActive ? 1 : 0;
        if (typeof valCopy.isByWeight === 'boolean') valCopy.isByWeight = valCopy.isByWeight ? 1 : 0;
        if (typeof valCopy.isSynced === 'boolean') valCopy.isSynced = valCopy.isSynced ? 1 : 0;
        if (typeof valCopy.stockDeducted === 'boolean') valCopy.stockDeducted = valCopy.stockDeducted ? 1 : 0;

        const keys = Object.keys(valCopy);
        const placeholders = keys.map(() => `?`).join(', ');
        const columns = keys.join(', ');
        const queryStr = `INSERT INTO ${this.tableName} (${columns}) VALUES (${placeholders}) RETURNING *`;
        
        const res = await this.executeQuery(queryStr, Object.values(valCopy));
        
        if (res.rows.length > 0) {
             const row = res.rows[0] as any;
             if (this.tableName === 'store_profiles' && typeof row.settings === 'string') {
                  try { row.settings = JSON.parse(row.settings); } catch (e) {}
             }
             if (this.tableName === 'orders' && typeof row.items === 'string') {
                  try { row.items = JSON.parse(row.items); } catch (e) {}
             }
             if (this.tableName === 'store_profiles') row.isActive = Boolean(row.isActive);
             if (this.tableName === 'products') {
                  row.isActive = Boolean(row.isActive);
                  row.isByWeight = Boolean(row.isByWeight);
                  row.showInMenu = Boolean(row.showInMenu ?? 1);
             }
             if (this.tableName === 'orders') {
                  row.isSynced = Boolean(row.isSynced);
                  row.stockDeducted = Boolean(row.stockDeducted ?? 1);
             }
             if (this.tableName === 'customers') {
                  row.isLoyaltyParticipant = Boolean(row.isLoyaltyParticipant ?? 1);
             }
             results.push(row);
        } else {
             results.push(val);
        }
      }
      return { data: results, error: null };
    } catch (err: any) {
      console.error("Turso Insert Error:", err);
      return { data: null, error: err };
    }
  }

  async upsert(values: any[]) {
    await ensureSchema();
    try {
        const results = [];
        for (const val of values) {
            const id = val.id;
            if (id) {
                const existing = await this.from(this.tableName).eq('id', id).maybeSingle();
                if (existing.data) {
                    const updated = await this.from(this.tableName).eq('id', id).update(val);
                    if (updated.error) throw updated.error;
                    if (updated.data && updated.data.length > 0) {
                        results.push(updated.data[0]);
                    } else {
                        results.push(val);
                    }
                    continue;
                }
            }
            const inserted = await this.insert([val]);
            if (inserted.error) throw inserted.error;
            if (inserted.data && inserted.data.length > 0) {
                results.push(inserted.data[0]);
            } else {
                results.push(val);
            }
        }
        return { data: results, error: null };
    } catch (err: any) {
        return { data: null, error: err };
    }
  }

  async update(values: any) {
    if (this.queries.length === 0) {
        console.error("Tentativa de UPDATE sem filtros bloqueada por segurança.");
        return { data: null, error: { message: "Filtros são necessários para atualização." } };
    }
    await ensureSchema();
    try {
      const valCopy = { ...values };
      if (this.tableName === 'orders') valCopy.updatedAt = Date.now();
      
      if ((this.tableName === 'products' || this.tableName === 'store_profiles') && valCopy.isactive !== undefined && valCopy.isActive === undefined) {
        valCopy.isActive = valCopy.isactive;
      }
      if (this.tableName === 'store_profiles' && valCopy.logourl !== undefined && valCopy.logoUrl === undefined) {
        valCopy.logoUrl = valCopy.logourl;
      }

      // Filter and sanitize object keys based on allowed columns in the table definition
      const allowedColumns = TABLE_COLUMNS[this.tableName];
      if (allowedColumns) {
        for (const key of Object.keys(valCopy)) {
          if (!allowedColumns.includes(key)) {
            delete valCopy[key];
          }
        }
      }

      if (this.tableName === 'store_profiles' && valCopy.settings && typeof valCopy.settings === 'object') {
           valCopy.settings = JSON.stringify(valCopy.settings);
      }
      if (this.tableName === 'orders' && valCopy.items && typeof valCopy.items === 'object') {
           valCopy.items = JSON.stringify(valCopy.items);
      }
      if (this.tableName === 'products' && valCopy.complements && typeof valCopy.complements === 'object') {
           valCopy.complements = JSON.stringify(valCopy.complements);
      }
      if (this.tableName === 'products' && valCopy.comboItems && typeof valCopy.comboItems === 'object') {
           valCopy.comboItems = JSON.stringify(valCopy.comboItems);
      }
      if (this.tableName === 'products' && valCopy.featuredDays && typeof valCopy.featuredDays === 'object') {
           valCopy.featuredDays = JSON.stringify(valCopy.featuredDays);
      }
      if (this.tableName === 'products' && typeof valCopy.isCombo === 'boolean') {
           valCopy.isCombo = valCopy.isCombo ? 1 : 0;
      }

      if (typeof valCopy.isActive === 'boolean') valCopy.isActive = valCopy.isActive ? 1 : 0;
      if (typeof valCopy.isByWeight === 'boolean') valCopy.isByWeight = valCopy.isByWeight ? 1 : 0;
      if (typeof valCopy.showInMenu === 'boolean') valCopy.showInMenu = valCopy.showInMenu ? 1 : 0;
      if (typeof valCopy.isSynced === 'boolean') valCopy.isSynced = valCopy.isSynced ? 1 : 0;
      if (typeof valCopy.stockDeducted === 'boolean') valCopy.stockDeducted = valCopy.stockDeducted ? 1 : 0;

      const keys = Object.keys(valCopy);
      const setClause = keys.map((k) => `${k} = ?`).join(', ');
      let queryStr = `UPDATE ${this.tableName} SET ${setClause}`;
      
      const args = [...Object.values(valCopy)];

      if (this.queries.length > 0) {
        queryStr += ` WHERE ${this.queries.join(' AND ')}`;
        args.push(...this.params);
      }
      
      queryStr += ` RETURNING *`;
      const result = await this.executeQuery(queryStr, args);
      
      const rows = result.rows.map(row => {
          const processedRow: any = { ...row };
          if (this.tableName === 'store_profiles' && typeof processedRow.settings === 'string') {
               try { processedRow.settings = JSON.parse(processedRow.settings); } catch (e) {}
          }
          if (this.tableName === 'orders' && typeof processedRow.items === 'string') {
               try { processedRow.items = JSON.parse(processedRow.items); } catch (e) {}
          }
          if (this.tableName === 'store_profiles') processedRow.isActive = Boolean(processedRow.isActive);
          if (this.tableName === 'products') {
               processedRow.isActive = Boolean(processedRow.isActive);
               processedRow.isByWeight = Boolean(processedRow.isByWeight);
               processedRow.showInMenu = Boolean(processedRow.showInMenu ?? 1);
          }
          if (this.tableName === 'orders') {
               processedRow.isSynced = Boolean(processedRow.isSynced);
               processedRow.stockDeducted = Boolean(processedRow.stockDeducted ?? 1);
          }
          if (this.tableName === 'customers') {
               processedRow.isLoyaltyParticipant = Boolean(processedRow.isLoyaltyParticipant ?? 1);
          }
          return processedRow;
      });

      return { data: rows, error: null };
    } catch (err: any) {
      return { data: null, error: err };
    }
  }

  async delete() {
    if (this.queries.length === 0) {
        console.error("Tentativa de DELETE sem filtros bloqueada por segurança.");
        return { data: null, error: { message: "Filtros são necessários para exclusão." } };
    }
    if (this.tableName === 'store_profiles' || this.tableName === 'ecosystem_billing_config') await ensureSchema();
    try {
      let queryStr = `DELETE FROM ${this.tableName}`;
      if (this.queries.length > 0) {
        queryStr += ` WHERE ${this.queries.join(' AND ')}`;
      }
      const result = await this.executeQuery(queryStr, this.params);
      return { data: result.rows, error: null };
    } catch (err: any) {
      return { data: null, error: err };
    }
  }

  auth = {
    getSession: async () => ({ data: { session: null } }),
    signInWithPassword: async ({ email, password, store_id }: any) => {
      // Auth should check the Store DB if connected, or Main DB?
      // Usually auth is per store.
      // The executeQuery logic handles this (waitstaff table -> Store DB).
      
      let query = `SELECT * FROM waitstaff WHERE name = ? AND password = ?`;
      let params = [email, password];
      
      if (store_id) {
        query += ` AND store_id = ?`;
        params.push(store_id);
      }
      
      query += ` LIMIT 1`;
      
      // We need to use executeQuery here to respect the store connection
      // But auth is a property, not a method on the instance.
      // We need to access the static state or create an instance.
      // Let's create a temp instance to use executeQuery
      const tempInstance = new TursoBridge();
      tempInstance.tableName = 'waitstaff'; 
      const res = await tempInstance.executeQuery(query, params);

      if (res.rows.length > 0) {
        const user = res.rows[0] as any;
        return { 
          data: { 
            user: { 
              id: user.id, 
              email: user.name,
              role: user.role,
              store_id: user.store_id
            } 
          }, 
          error: null 
        };
      }
      return { data: { user: null }, error: { message: 'Credenciais inválidas' } };
    },
    signOut: async () => ({ error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } })
  };

  // Backup and Restore Functions
  async backupDatabase(storeId?: string) {
      // Backup should respect the current connection
      // If connected to a store DB, backup that DB.
      // If on Main DB, backup Main DB.
      
      // If storeId is provided, we filter by it.
      
      try {
          const tables = ['store_profiles', 'categories', 'products', 'waitstaff', 'orders'];
          const backupData: any = {};

          for (const table of tables) {
              // Skip store_profiles if we are on a Store DB (it shouldn't be there usually, or it's a replica)
              // But for simplicity, let's try to select from all.
              
              let query = `SELECT * FROM ${table}`;
              const params = [];
              
              if (storeId) {
                  if (table === 'store_profiles') {
                      query += ` WHERE id = ?`;
                      params.push(storeId);
                  } else {
                      query += ` WHERE store_id = ?`;
                      params.push(storeId);
                  }
              }
              
              const tempInstance = new TursoBridge();
              tempInstance.tableName = table;
              const result = await tempInstance.executeQuery(query, params);
              backupData[table] = result.rows;
          }

          return { data: JSON.stringify(backupData), error: null };
      } catch (err: any) {
          return { data: null, error: err };
      }
  }

  private async executeBatch(statements: { q: string, params: any[] }[]) {
      const useStoreDb = TursoBridge.storeDbUrl && TursoBridge.storeDbToken && this.tableName !== 'store_profiles';
      
      const targetUrl = useStoreDb ? TursoBridge.storeDbUrl! : getTursoUrl();
      const targetToken = useStoreDb ? TursoBridge.storeDbToken! : getTursoAuthToken();

      const initKey = targetUrl + TursoBridge.SCHEMA_VERSION;
      if (useStoreDb && !TursoBridge.isStoreSchemaCached(initKey)) {
          if (!TursoBridge.initializationPromises.has(initKey)) {
              TursoBridge.initializationPromises.set(initKey, this.ensureStoreSchema(targetUrl, targetToken));
          }
          try {
              await TursoBridge.initializationPromises.get(initKey);
              TursoBridge.markStoreSchemaCached(initKey);
          } catch (e) {
              console.error("Falha na inicialização do schema da loja", e);
          } finally {
              TursoBridge.initializationPromises.delete(initKey);
          }
      }

      // Ensure URL uses https:// instead of libsql://
      let httpUrl = targetUrl.trim();
      if (httpUrl.startsWith('libsql://')) {
          httpUrl = httpUrl.replace(/^libsql:\/\//, 'https://');
      } else if (!httpUrl.startsWith('http://') && !httpUrl.startsWith('https://')) {
          httpUrl = 'https://' + httpUrl;
      }
      httpUrl = httpUrl.replace(/\/$/, '');
      const cleanToken = targetToken ? targetToken.trim() : '';

      // Sanitize args for SQLite
      const sanitizedStatements = statements.map(s => ({
          q: s.q,
          params: s.params.map(arg => {
            if (typeof arg === 'boolean') return arg ? 1 : 0;
            return arg;
          })
      }));

      try {
        const response = await fetch(httpUrl, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${cleanToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            statements: sanitizedStatements
          })
        });

        if (!response.ok) {
          const text = await response.text();
          console.error(`Turso Batch HTTP Error: ${response.status} ${text}`);
          throw new Error(`Turso HTTP Error ${response.status}: ${text}`);
        }

        const json = await response.json();
        if (!Array.isArray(json)) throw new Error("Invalid response format");
        
        // Check for errors in any result
        for (const result of json) {
            if (result.error) {
                const errorMessage = typeof result.error === 'string' ? result.error : (result.error.message || JSON.stringify(result.error));
                throw new Error(errorMessage);
            }
        }

        return { success: true };
      } catch (err: any) {
        console.error("Turso Batch Execute Error:", err);
        if (err.message === 'Failed to fetch' || err.message.includes('NetworkError')) {
            throw new Error(`Falha de conexão com o banco de dados (${httpUrl}). Verifique a URL e sua conexão com a internet.`);
        }
        throw err;
      }
  }

  async restoreDatabase(backupJson: string, storeId?: string) {
      try {
          const backupData = JSON.parse(backupJson);
          const tables = ['store_profiles', 'categories', 'products', 'waitstaff', 'orders'];

          for (const table of tables) {
              if (backupData[table] && backupData[table].length > 0) {
                  // 1. Delete existing data
                  let deleteQuery = `DELETE FROM ${table}`;
                  const deleteParams = [];
                  
                  if (storeId) {
                      if (table === 'store_profiles') {
                          deleteQuery += ` WHERE id = ?`;
                          deleteParams.push(storeId);
                      } else {
                          deleteQuery += ` WHERE store_id = ?`;
                          deleteParams.push(storeId);
                      }
                  }
                  
                  const tempInstance = new TursoBridge();
                  tempInstance.tableName = table;
                  await tempInstance.executeQuery(deleteQuery, deleteParams);
                  
                  // 2. Batch Insert
                  const rows = backupData[table];
                  const CHUNK_SIZE = 50; // Turso might have limits on statements per request

                  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
                      const chunk = rows.slice(i, i + CHUNK_SIZE);
                      const statements = chunk.map((row: any) => {
                          // Prepare row data
                          const rowCopy = { ...row };
                          
                          // Stringify JSON fields
                          if (table === 'store_profiles' && rowCopy.settings && typeof rowCopy.settings === 'object') {
                              rowCopy.settings = JSON.stringify(rowCopy.settings);
                          }
                          if (table === 'orders' && rowCopy.items && typeof rowCopy.items === 'object') {
                              rowCopy.items = JSON.stringify(rowCopy.items);
                          }

                          // Ensure Booleans are 0/1 (though executeBatch handles boolean type, JSON.parse gives boolean)
                          if (typeof rowCopy.isActive === 'boolean') rowCopy.isActive = rowCopy.isActive ? 1 : 0;
                          if (typeof rowCopy.isByWeight === 'boolean') rowCopy.isByWeight = rowCopy.isByWeight ? 1 : 0;

                          const keys = Object.keys(rowCopy);
                          const placeholders = keys.map(() => '?').join(', ');
                          const columns = keys.join(', ');
                          const values = Object.values(rowCopy);

                          return {
                              q: `INSERT INTO ${table} (${columns}) VALUES (${placeholders})`,
                              params: values
                          };
                      });

                      await tempInstance.executeBatch(statements);
                  }
              }
          }
          return { success: true, error: null };
      } catch (err: any) {
          console.error("Restore Error:", err);
          return { success: false, error: err };
      }
  }

  // Helper to connect
  connectToStore(url: string, token: string) {
      TursoBridge.connectToStore(url, token);
  }
  
  disconnectStore() {
      TursoBridge.disconnectStore();
  }

  async cleanupOldData(storeId: string, days: number = 40) {
      if (!storeId) return;
      try {
          const cutoffTime = Date.now() - (days * 24 * 60 * 60 * 1000);
          
          // Delete old cash movements
          const tempInstance1 = new TursoBridge();
          tempInstance1.tableName = 'cash_movements';
          await tempInstance1.executeQuery(
              `DELETE FROM cash_movements WHERE store_id = ? AND createdAt < ?`,
              [storeId, cutoffTime]
          );

          // Delete old register sessions
          const tempInstance2 = new TursoBridge();
          tempInstance2.tableName = 'register_sessions';
          await tempInstance2.executeQuery(
              `DELETE FROM register_sessions WHERE store_id = ? AND opened_at < ?`,
              [storeId, cutoffTime]
          );
          
          // Delete old orders
          const tempInstance3 = new TursoBridge();
          tempInstance3.tableName = 'orders';
          await tempInstance3.executeQuery(
              `DELETE FROM orders WHERE store_id = ? AND createdAt < ?`,
              [storeId, cutoffTime]
          );
          
          console.log(`Cleaned up data older than ${days} days.`);
      } catch (err) {
          console.error("Error cleaning up old data:", err);
      }
  }

  /**
   * Atomically adjusts stock for multiple products in a single Turso HTTP batch request,
   * eliminating N+1 SELECT+UPDATE roundtrips and preventing race conditions.
   */
  async batchStockUpdates(
    adjustments: Map<string, number> | { productId: string; diff: number }[],
    options: { toggleActive?: boolean } = {}
  ): Promise<Map<string, { stock: number; isActive: boolean }>> {
    const entries: { productId: string; diff: number }[] = Array.isArray(adjustments)
      ? adjustments.filter(a => a.diff !== 0)
      : Array.from(adjustments.entries())
          .filter(([, diff]) => diff !== 0)
          .map(([productId, diff]) => ({ productId, diff }));

    const resultMap = new Map<string, { stock: number; isActive: boolean }>();
    if (entries.length === 0) return resultMap;

    const batchBridge = new TursoBridge();
    batchBridge.tableName = 'products';

    const statements = entries.map(({ productId, diff }) => {
      if (options.toggleActive) {
        return {
          q: `UPDATE products SET stock = stock + ?, isActive = CASE WHEN (stock + ?) <= 0 THEN 0 ELSE 1 END WHERE id = ? AND stock IS NOT NULL`,
          params: [diff, diff, productId],
        };
      }
      return {
        q: `UPDATE products SET stock = stock + ? WHERE id = ? AND stock IS NOT NULL`,
        params: [diff, productId],
      };
    });

    await batchBridge.executeBatch(statements);

    // Fetch updated stock states in chunked queries to avoid SQLite variable limits
    const ids = entries.map(e => e.productId);
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      const { data } = await this.from('products').select('id, stock, isActive').in('id', chunk);
      if (Array.isArray(data)) {
        for (const row of data) {
          if (row.stock != null) {
            resultMap.set(String(row.id), {
              stock: Number(row.stock),
              isActive: Boolean(row.isActive),
            });
          }
        }
      }
    }

    return resultMap;
  }

  private static driverTableReadyKeys = new Set<string>();

  async ensureDriverLocationsTable(): Promise<void> {
    const useStoreDb = TursoBridge.storeDbUrl && TursoBridge.storeDbToken;
    const targetUrl = useStoreDb ? TursoBridge.storeDbUrl! : getTursoUrl();
    const targetToken = useStoreDb ? TursoBridge.storeDbToken! : getTursoAuthToken();
    const cacheKey = `driver_loc_tbl_v1_${targetUrl}`;

    if (TursoBridge.driverTableReadyKeys.has(cacheKey)) return;
    if (typeof localStorage !== 'undefined' && localStorage.getItem(cacheKey) === '1') {
      TursoBridge.driverTableReadyKeys.add(cacheKey);
      return;
    }

    await executeRawBatch(targetUrl, targetToken, [
      {
        q: `CREATE TABLE IF NOT EXISTS driver_locations (
          id TEXT PRIMARY KEY,
          store_id TEXT,
          driver_id TEXT,
          driver_name TEXT,
          latitude REAL,
          longitude REAL,
          accuracy REAL,
          speed REAL,
          heading REAL,
          is_tracking INTEGER DEFAULT 1,
          updated_at INTEGER
        )`,
      },
      {
        q: `CREATE INDEX IF NOT EXISTS idx_driver_locations_store_driver ON driver_locations(store_id, driver_id)`,
      },
    ]);

    TursoBridge.driverTableReadyKeys.add(cacheKey);
    if (typeof localStorage !== 'undefined') {
      try { localStorage.setItem(cacheKey, '1'); } catch {}
    }
  }

  /**
   * Single atomic write (0 prior reads) using SQLite UPSERT.
   * Keeps exactly 1 row per driver in driver_locations.
   */
  async upsertDriverLocation(loc: {
    store_id: string;
    driver_id: string;
    driver_name: string;
    latitude: number;
    longitude: number;
    accuracy?: number;
    speed?: number | null;
    heading?: number | null;
    is_tracking: boolean;
    updated_at?: number;
  }): Promise<void> {
    await this.ensureDriverLocationsTable();
    const bridge = new TursoBridge();
    bridge.tableName = 'driver_locations';
    const rowId = `${loc.store_id}_${loc.driver_id}`;
    const updatedAt = loc.updated_at || Date.now();

    await bridge.executeQuery(
      `INSERT INTO driver_locations (id, store_id, driver_id, driver_name, latitude, longitude, accuracy, speed, heading, is_tracking, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         driver_name = excluded.driver_name,
         latitude = excluded.latitude,
         longitude = excluded.longitude,
         accuracy = excluded.accuracy,
         speed = excluded.speed,
         heading = excluded.heading,
         is_tracking = excluded.is_tracking,
         updated_at = excluded.updated_at`,
      [
        rowId,
        loc.store_id,
        loc.driver_id,
        loc.driver_name,
        loc.latitude,
        loc.longitude,
        loc.accuracy ?? null,
        loc.speed ?? null,
        loc.heading ?? null,
        loc.is_tracking ? 1 : 0,
        updatedAt,
      ]
    );
  }

  /**
   * Single lightweight read for driver locations (optionally filtered by one driver).
   */
  async getDriverLocations(storeId: string, driverId?: string): Promise<any[]> {
    await this.ensureDriverLocationsTable();
    let query = this.from('driver_locations')
      .select('id, store_id, driver_id, driver_name, latitude, longitude, accuracy, speed, heading, is_tracking, updated_at')
      .eq('store_id', storeId);
    if (driverId) {
      query = query.eq('driver_id', driverId);
    }
    const { data, error } = await query;
    if (error) throw error;
    return (Array.isArray(data) ? data : []).map((row: any) => ({
      ...row,
      latitude: Number(row.latitude),
      longitude: Number(row.longitude),
      accuracy: row.accuracy != null ? Number(row.accuracy) : undefined,
      speed: row.speed != null ? Number(row.speed) : null,
      heading: row.heading != null ? Number(row.heading) : null,
      is_tracking: Boolean(row.is_tracking),
      updated_at: Number(row.updated_at || 0),
    }));
  }
}

export const supabase = new TursoBridge();
