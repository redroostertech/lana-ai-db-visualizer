/**
 * Lana AI Database Visualizer - Electron Main Process
 */

const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const url = require('url');
const fs = require('fs').promises;
const Store = require('electron-store');
const { Pool } = require('pg');

// Enable hot-reload in development (like nodemon for Electron)
if (process.env.NODE_ENV === 'development') {
  try {
    // Use process.execPath which points to the current Electron executable
    require('electron-reload')(__dirname, {
      electron: process.execPath,
      hardResetMethod: 'exit',
      ignore: ['node_modules/**', '*.log']
    });
  } catch (err) {
    // Silently fail - hot reload is optional
    console.log('Hot reload not available:', err.message);
  }
}

// Keep a global reference of the window object
let mainWindow;
let dbPool = null;

// Store for database connection settings
const dbStore = new Store({ name: 'db-connection' });

/**
 * Create file:// URL that works on all platforms
 */
function createFileUrl(filePath) {
  let normalizedPath = filePath;
  if (process.platform === 'win32') {
    normalizedPath = filePath.replace(/\\/g, '/');
    if (!normalizedPath.startsWith('/')) {
      normalizedPath = '/' + normalizedPath;
    }
  }
  return url.format({
    pathname: normalizedPath,
    protocol: 'file:',
    slashes: true
  });
}

/**
 * Create database connection pool
 */
function createDbPool(config) {
  if (dbPool) {
    dbPool.end();
  }

  const poolConfig = {
    host: config.host || '127.0.0.1',
    port: parseInt(config.port || '5432'),
    database: config.database || 'lana_chef',
    user: config.user || 'redroostertechnologies',
    password: config.password || '', // Empty for trust authentication
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
  };

  if (config.ssl === true || config.ssl === 'true') {
    poolConfig.ssl = {
      rejectUnauthorized: false
    };
  }

  dbPool = new Pool(poolConfig);

  dbPool.on('error', (err) => {
    console.error('[PostgreSQL] Unexpected error on idle client', err);
  });

  return dbPool;
}

/**
 * Create the main application window
 */
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1600,
    height: 1000,
    minWidth: 1200,
    minHeight: 800,
    backgroundColor: '#1a1a1a',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'electron-preload.js'),
      sandbox: false,
      webSecurity: false
    },
    show: false
  });

  const startUrl = createFileUrl(path.join(__dirname, 'public_html', 'index.html'));
  mainWindow.loadURL(startUrl);

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Open DevTools in development mode
  if (process.env.NODE_ENV === 'development') {
    mainWindow.webContents.openDevTools();
  }
}

/**
 * IPC Handlers
 */

// Database connection management
ipcMain.handle('db-connect', async (event, config) => {
  try {
    const pool = createDbPool(config);
    // Test connection
    const client = await pool.connect();
    await client.query('SELECT NOW()');
    client.release();
    
    // Save connection config (without password for security)
    dbStore.set('connection', {
      host: config.host,
      port: config.port,
      database: config.database,
      user: config.user,
      ssl: config.ssl
    });
    
    return { success: true };
  } catch (error) {
    console.error('Database connection failed:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('db-disconnect', async () => {
  try {
    if (dbPool) {
      await dbPool.end();
      dbPool = null;
    }
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('db-get-saved-connection', async () => {
  return dbStore.get('connection', null);
});

// Database metadata queries
ipcMain.handle('db-get-schemas', async () => {
  if (!dbPool) {
    throw new Error('Database not connected');
  }
  const result = await dbPool.query(`
    SELECT schema_name 
    FROM information_schema.schemata 
    WHERE schema_name NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
    ORDER BY schema_name
  `);
  return result.rows.map(row => row.schema_name);
});

ipcMain.handle('db-get-tables', async (event, schemaName = 'public') => {
  if (!dbPool) {
    throw new Error('Database not connected');
  }
  const result = await dbPool.query(`
    SELECT 
      table_name,
      table_type
    FROM information_schema.tables
    WHERE table_schema = $1
    ORDER BY table_name
  `, [schemaName]);
  return result.rows;
});

ipcMain.handle('db-get-table-columns', async (event, schemaName, tableName) => {
  if (!dbPool) {
    throw new Error('Database not connected');
  }
  const result = await dbPool.query(`
    SELECT 
      column_name,
      data_type,
      character_maximum_length,
      is_nullable,
      column_default,
      ordinal_position
    FROM information_schema.columns
    WHERE table_schema = $1 AND table_name = $2
    ORDER BY ordinal_position
  `, [schemaName, tableName]);
  return result.rows;
});

ipcMain.handle('db-get-indexes', async (event, schemaName = 'public') => {
  if (!dbPool) {
    throw new Error('Database not connected');
  }
  const result = await dbPool.query(`
    SELECT 
      i.indexname,
      i.tablename,
      i.indexdef,
      CASE WHEN i.indexdef LIKE '%UNIQUE%' THEN true ELSE false END as is_unique
    FROM pg_indexes i
    WHERE i.schemaname = $1
    ORDER BY i.tablename, i.indexname
  `, [schemaName]);
  return result.rows;
});

ipcMain.handle('db-get-roles', async () => {
  if (!dbPool) {
    throw new Error('Database not connected');
  }
  const result = await dbPool.query(`
    SELECT 
      rolname,
      rolsuper,
      rolcreaterole,
      rolcreatedb,
      rolcanlogin,
      rolreplication
    FROM pg_roles
    ORDER BY rolname
  `);
  return result.rows;
});

ipcMain.handle('db-get-foreign-keys', async (event, schemaName = 'public') => {
  if (!dbPool) {
    throw new Error('Database not connected');
  }
  const result = await dbPool.query(`
    SELECT
      tc.table_name,
      kcu.column_name,
      ccu.table_name AS foreign_table_name,
      ccu.column_name AS foreign_column_name,
      tc.constraint_name
    FROM information_schema.table_constraints AS tc
    JOIN information_schema.key_column_usage AS kcu
      ON tc.constraint_name = kcu.constraint_name
      AND tc.table_schema = kcu.table_schema
    JOIN information_schema.constraint_column_usage AS ccu
      ON ccu.constraint_name = tc.constraint_name
      AND ccu.table_schema = tc.table_schema
    WHERE tc.constraint_type = 'FOREIGN KEY'
      AND tc.table_schema = $1
    ORDER BY tc.table_name, kcu.column_name
  `, [schemaName]);
  return result.rows;
});

// Helper function to safely quote identifiers
function quoteIdent(str) {
  return `"${String(str).replace(/"/g, '""')}"`;
}

// Helper function to validate schema and table exist
async function validateTable(schemaName, tableName) {
  if (!dbPool) {
    throw new Error('Database not connected');
  }
  const result = await dbPool.query(`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = $1 AND table_name = $2
  `, [schemaName, tableName]);
  if (result.rows.length === 0) {
    throw new Error(`Table ${schemaName}.${tableName} does not exist`);
  }
}

ipcMain.handle('db-get-table-data', async (event, schemaName, tableName, limit = 25, offset = 0, orderBy = null, orderDirection = 'DESC', filters = {}) => {
  if (!dbPool) {
    throw new Error('Database not connected');
  }
  // Validate table exists
  await validateTable(schemaName, tableName);
  
  // Build WHERE clause from filters
  const whereConditions = [];
  const filterParams = [];
  let paramIndex = 1;
  
  if (filters && Object.keys(filters).length > 0) {
    // Get all column names to validate filters
    const columnsResult = await dbPool.query(`
      SELECT column_name, data_type 
      FROM information_schema.columns 
      WHERE table_schema = $1 AND table_name = $2
    `, [schemaName, tableName]);
    
    const validColumns = {};
    columnsResult.rows.forEach(col => {
      validColumns[col.column_name] = col.data_type;
    });
    
    for (const [columnName, filter] of Object.entries(filters)) {
      if (!validColumns[columnName] || !filter.operator || filter.value === null || filter.value === undefined || filter.value === '') {
        continue; // Skip invalid filters
      }
      
      const columnType = validColumns[columnName];
      const quotedColumn = quoteIdent(columnName);
      
      switch (filter.operator) {
        case 'equals':
          whereConditions.push(`${quotedColumn} = $${paramIndex}`);
          filterParams.push(filter.value);
          paramIndex++;
          break;
        case 'not_equals':
          whereConditions.push(`${quotedColumn} != $${paramIndex}`);
          filterParams.push(filter.value);
          paramIndex++;
          break;
        case 'contains':
          whereConditions.push(`${quotedColumn}::text LIKE $${paramIndex}`);
          filterParams.push(`%${filter.value}%`);
          paramIndex++;
          break;
        case 'not_contains':
          whereConditions.push(`${quotedColumn}::text NOT LIKE $${paramIndex}`);
          filterParams.push(`%${filter.value}%`);
          paramIndex++;
          break;
        case 'starts_with':
          whereConditions.push(`${quotedColumn}::text LIKE $${paramIndex}`);
          filterParams.push(`${filter.value}%`);
          paramIndex++;
          break;
        case 'ends_with':
          whereConditions.push(`${quotedColumn}::text LIKE $${paramIndex}`);
          filterParams.push(`%${filter.value}`);
          paramIndex++;
          break;
        case 'greater_than':
          whereConditions.push(`${quotedColumn} > $${paramIndex}`);
          filterParams.push(filter.value);
          paramIndex++;
          break;
        case 'less_than':
          whereConditions.push(`${quotedColumn} < $${paramIndex}`);
          filterParams.push(filter.value);
          paramIndex++;
          break;
        case 'greater_equal':
          whereConditions.push(`${quotedColumn} >= $${paramIndex}`);
          filterParams.push(filter.value);
          paramIndex++;
          break;
        case 'less_equal':
          whereConditions.push(`${quotedColumn} <= $${paramIndex}`);
          filterParams.push(filter.value);
          paramIndex++;
          break;
        case 'is_null':
          whereConditions.push(`${quotedColumn} IS NULL`);
          break;
        case 'is_not_null':
          whereConditions.push(`${quotedColumn} IS NOT NULL`);
          break;
        case 'in':
          // For IN operator, we need to handle array values
          if (Array.isArray(filter.value) && filter.value.length > 0) {
            const placeholders = filter.value.map(() => `$${paramIndex++}`).join(', ');
            whereConditions.push(`${quotedColumn} IN (${placeholders})`);
            filterParams.push(...filter.value);
          }
          break;
      }
    }
  }
  
  const whereClause = whereConditions.length > 0 ? ` WHERE ${whereConditions.join(' AND ')}` : '';
  
  // Build ORDER BY clause
  let orderByClause = '';
  if (orderBy) {
    // Validate that the column exists in the table
    const columnsResult = await dbPool.query(`
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_schema = $1 AND table_name = $2 AND column_name = $3
    `, [schemaName, tableName, orderBy]);
    
    if (columnsResult.rows.length > 0) {
      const validDirection = orderDirection.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
      orderByClause = ` ORDER BY ${quoteIdent(orderBy)} ${validDirection}`;
    }
    // If column doesn't exist, silently ignore and don't add ORDER BY
  }
  
  // Build query with filters, order, limit, and offset
  const queryParams = [...filterParams, limit, offset];
  const result = await dbPool.query(`
    SELECT * FROM ${quoteIdent(schemaName)}.${quoteIdent(tableName)}${whereClause}${orderByClause} LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
  `, queryParams);
  
  return {
    rows: result.rows,
    rowCount: result.rowCount
  };
});

ipcMain.handle('db-get-table-count', async (event, schemaName, tableName) => {
  if (!dbPool) {
    throw new Error('Database not connected');
  }
  // Validate table exists
  await validateTable(schemaName, tableName);
  // Use quote_ident to safely quote identifiers
  const result = await dbPool.query(`
    SELECT COUNT(*) as count FROM ${quoteIdent(schemaName)}.${quoteIdent(tableName)}
  `);
  return parseInt(result.rows[0].count);
});

ipcMain.handle('db-get-column-unique-values', async (event, schemaName, tableName, columnName) => {
  if (!dbPool) {
    throw new Error('Database not connected');
  }
  // Validate table exists
  await validateTable(schemaName, tableName);
  
  // Validate column exists
  const columnCheck = await dbPool.query(`
    SELECT column_name 
    FROM information_schema.columns 
    WHERE table_schema = $1 AND table_name = $2 AND column_name = $3
  `, [schemaName, tableName, columnName]);
  
  if (columnCheck.rows.length === 0) {
    throw new Error(`Column ${columnName} not found in table ${schemaName}.${tableName}`);
  }
  
  // Get unique values (limit to 1000 to avoid performance issues)
  // Exclude NULL values
  const result = await dbPool.query(`
    SELECT DISTINCT ${quoteIdent(columnName)} as value
    FROM ${quoteIdent(schemaName)}.${quoteIdent(tableName)}
    WHERE ${quoteIdent(columnName)} IS NOT NULL
    ORDER BY ${quoteIdent(columnName)}
    LIMIT 1000
  `);
  
  // Return array of values
  return result.rows.map(row => row.value);
});

// pg-boss jobs handlers
ipcMain.handle('db-get-pgboss-jobs', async (event, schemaName = 'pgboss', stateFilter = '') => {
  if (!dbPool) {
    throw new Error('Database not connected');
  }
  
  try {
    // Check if the job table exists
    const tableCheck = await dbPool.query(`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = $1 AND table_name = 'job'
      )
    `, [schemaName]);
    
    if (!tableCheck.rows[0].exists) {
      return { jobs: [], error: `pg-boss job table not found in schema '${schemaName}'` };
    }

    let query = `
      SELECT 
        id,
        name,
        state,
        priority,
        createdon,
        startedon,
        completedon,
        retrycount,
        retrylimit,
        data,
        output,
        expirein,
        keepuntil
      FROM ${quoteIdent(schemaName)}.job
    `;
    
    const params = [];
    if (stateFilter) {
      query += ` WHERE state = $1`;
      params.push(stateFilter);
    }
    
    query += ` ORDER BY createdon DESC LIMIT 1000`;
    
    const result = await dbPool.query(query, params);
    return { jobs: result.rows };
  } catch (error) {
    console.error('Error fetching pg-boss jobs:', error);
    return { jobs: [], error: error.message };
  }
});

ipcMain.handle('db-get-pgboss-job-detail', async (event, schemaName = 'pgboss', jobId) => {
  if (!dbPool) {
    throw new Error('Database not connected');
  }
  
  try {
    const result = await dbPool.query(`
      SELECT 
        id,
        name,
        state,
        priority,
        data,
        output,
        retrylimit,
        retrycount,
        retrydelay,
        startafter,
        startedon,
        singletonkey,
        singletonon,
        expirein,
        createdon,
        completedon,
        keepuntil,
        on_complete
      FROM ${quoteIdent(schemaName)}.job
      WHERE id = $1
    `, [jobId]);
    
    if (result.rows.length === 0) {
      return { job: null, error: 'Job not found' };
    }
    
    return { job: result.rows[0] };
  } catch (error) {
    console.error('Error fetching pg-boss job detail:', error);
    return { job: null, error: error.message };
  }
});

// CRUD Operations
ipcMain.handle('db-insert-row', async (event, schemaName, tableName, rowData) => {
  if (!dbPool) {
    throw new Error('Database not connected');
  }
  await validateTable(schemaName, tableName);

  try {
    // Get column information to properly format the query
    const columnsResult = await dbPool.query(`
      SELECT column_name, data_type, is_nullable
      FROM information_schema.columns
      WHERE table_schema = $1 AND table_name = $2
      ORDER BY ordinal_position
    `, [schemaName, tableName]);

    const columns = columnsResult.rows;

    // Build INSERT query with proper parameter placeholders
    const columnNames = Object.keys(rowData);
    const values = Object.values(rowData);
    const placeholders = columnNames.map((_, index) => `$${index + 1}`);

    // Validate that all provided columns exist in the table
    const invalidColumns = columnNames.filter(colName =>
      !columns.some(col => col.column_name === colName)
    );
    if (invalidColumns.length > 0) {
      throw new Error(`Invalid columns: ${invalidColumns.join(', ')}`);
    }

    // Check for NOT NULL constraints
    const nullableColumns = columns.filter(col => col.is_nullable === 'YES').map(col => col.column_name);
    const missingRequiredColumns = columns
      .filter(col => col.is_nullable === 'NO' && col.column_default === null)
      .map(col => col.column_name)
      .filter(colName => !columnNames.includes(colName));

    if (missingRequiredColumns.length > 0) {
      throw new Error(`Missing required columns: ${missingRequiredColumns.join(', ')}`);
    }

    const query = `
      INSERT INTO ${quoteIdent(schemaName)}.${quoteIdent(tableName)}
      (${columnNames.map(quoteIdent).join(', ')})
      VALUES (${placeholders.join(', ')})
      RETURNING *
    `;

    const result = await dbPool.query(query, values);
    return { success: true, row: result.rows[0] };
  } catch (error) {
    console.error('Insert error:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('db-update-row', async (event, schemaName, tableName, primaryKey, rowData) => {
  if (!dbPool) {
    throw new Error('Database not connected');
  }
  await validateTable(schemaName, tableName);

  try {
    // Get primary key information
    const pkResult = await dbPool.query(`
      SELECT a.attname as column_name
      FROM pg_index i
      JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
      WHERE i.indrelid = '${quoteIdent(schemaName)}.${quoteIdent(tableName)}'::regclass
      AND i.indisprimary
    `);

    if (pkResult.rows.length === 0) {
      throw new Error('No primary key found for this table');
    }

    const primaryKeyColumns = pkResult.rows.map(row => row.column_name);

    // Validate primary key data
    if (!primaryKey || typeof primaryKey !== 'object') {
      throw new Error('Primary key data is required');
    }

    const missingPkColumns = primaryKeyColumns.filter(col => !(col in primaryKey));
    if (missingPkColumns.length > 0) {
      throw new Error(`Missing primary key columns: ${missingPkColumns.join(', ')}`);
    }

    // Get column information
    const columnsResult = await dbPool.query(`
      SELECT column_name, data_type
      FROM information_schema.columns
      WHERE table_schema = $1 AND table_name = $2
    `, [schemaName, tableName]);

    const validColumns = columnsResult.rows.map(col => col.column_name);

    // Validate that all provided columns exist in the table
    const invalidColumns = Object.keys(rowData).filter(colName => !validColumns.includes(colName));
    if (invalidColumns.length > 0) {
      throw new Error(`Invalid columns: ${invalidColumns.join(', ')}`);
    }

    // Build WHERE clause for primary key
    const pkConditions = primaryKeyColumns.map((col, index) => `${quoteIdent(col)} = $${Object.keys(rowData).length + index + 1}`);
    const pkValues = primaryKeyColumns.map(col => primaryKey[col]);

    // Build SET clause
    const setColumns = Object.keys(rowData);
    const setPlaceholders = setColumns.map((col, index) => `${quoteIdent(col)} = $${index + 1}`);

    const query = `
      UPDATE ${quoteIdent(schemaName)}.${quoteIdent(tableName)}
      SET ${setPlaceholders.join(', ')}
      WHERE ${pkConditions.join(' AND ')}
      RETURNING *
    `;

    const values = [...Object.values(rowData), ...pkValues];
    const result = await dbPool.query(query, values);

    if (result.rowCount === 0) {
      throw new Error('No rows were updated. Row may not exist or primary key values are incorrect.');
    }

    return { success: true, row: result.rows[0] };
  } catch (error) {
    console.error('Update error:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('db-delete-row', async (event, schemaName, tableName, primaryKey) => {
  if (!dbPool) {
    throw new Error('Database not connected');
  }
  await validateTable(schemaName, tableName);

  try {
    // Get primary key information
    const pkResult = await dbPool.query(`
      SELECT a.attname as column_name
      FROM pg_index i
      JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
      WHERE i.indrelid = '${quoteIdent(schemaName)}.${quoteIdent(tableName)}'::regclass
      AND i.indisprimary
    `);

    if (pkResult.rows.length === 0) {
      throw new Error('No primary key found for this table');
    }

    const primaryKeyColumns = pkResult.rows.map(row => row.column_name);

    // Validate primary key data
    if (!primaryKey || typeof primaryKey !== 'object') {
      throw new Error('Primary key data is required');
    }

    const missingPkColumns = primaryKeyColumns.filter(col => !(col in primaryKey));
    if (missingPkColumns.length > 0) {
      throw new Error(`Missing primary key columns: ${missingPkColumns.join(', ')}`);
    }

    // Build WHERE clause for primary key
    const pkConditions = primaryKeyColumns.map((col, index) => `${quoteIdent(col)} = $${index + 1}`);
    const pkValues = primaryKeyColumns.map(col => primaryKey[col]);

    const query = `
      DELETE FROM ${quoteIdent(schemaName)}.${quoteIdent(tableName)}
      WHERE ${pkConditions.join(' AND ')}
    `;

    const result = await dbPool.query(query, pkValues);

    return { success: true, deletedCount: result.rowCount };
  } catch (error) {
    console.error('Delete error:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('db-get-primary-key', async (event, schemaName, tableName) => {
  if (!dbPool) {
    throw new Error('Database not connected');
  }
  await validateTable(schemaName, tableName);

  try {
    const result = await dbPool.query(`
      SELECT a.attname as column_name
      FROM pg_index i
      JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
      WHERE i.indrelid = '${quoteIdent(schemaName)}.${quoteIdent(tableName)}'::regclass
      AND i.indisprimary
      ORDER BY array_position(i.indkey, a.attnum)
    `);

    return result.rows.map(row => row.column_name);
  } catch (error) {
    console.error('Error getting primary key:', error);
    return [];
  }
});

// Migration source management
const migrationStore = new Store({ name: 'migration-sources' });

// UI preferences store
const uiPreferencesStore = new Store({ name: 'ui-preferences' });

ipcMain.handle('migration-get-sources', async () => {
  return migrationStore.get('sources', []);
});

ipcMain.handle('migration-add-source', async (event, sourcePath) => {
  try {
    const sources = migrationStore.get('sources', []);
    if (sources.includes(sourcePath)) {
      return { success: false, error: 'Source already exists' };
    }
    // Verify path exists
    const stats = await fs.stat(sourcePath);
    if (!stats.isDirectory()) {
      return { success: false, error: 'Path is not a directory' };
    }
    sources.push(sourcePath);
    migrationStore.set('sources', sources);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('migration-remove-source', async (event, sourcePath) => {
  try {
    const sources = migrationStore.get('sources', []);
    const filtered = sources.filter(s => s !== sourcePath);
    migrationStore.set('sources', filtered);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('migration-select-directory', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: 'Select Migration Directory'
  });
  if (!result.canceled && result.filePaths.length > 0) {
    return { success: true, path: result.filePaths[0] };
  }
  return { success: false };
});

ipcMain.handle('migration-list-files', async (event, sourcePath) => {
  try {
    const files = await fs.readdir(sourcePath);
    const sqlFiles = files
      .filter(f => f.endsWith('.sql'))
      .map(f => ({
        name: f,
        path: path.join(sourcePath, f)
      }))
      .sort();
    return { success: true, files: sqlFiles };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('migration-read-file', async (event, filePath) => {
  try {
    const content = await fs.readFile(filePath, 'utf-8');
    return { success: true, content };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// UI Preferences
ipcMain.handle('ui-get-table-view', async () => {
  return uiPreferencesStore.get('tableView', 'grid'); // Default to grid
});

ipcMain.handle('ui-set-table-view', async (event, view) => {
  uiPreferencesStore.set('tableView', view);
  return { success: true };
});

// Application lifecycle
app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (dbPool) {
    dbPool.end();
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  if (dbPool) {
    dbPool.end();
  }
});

