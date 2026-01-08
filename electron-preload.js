/**
 * Lana AI Database Visualizer - Electron Preload Script
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // Database connection
  dbConnect: (config) => ipcRenderer.invoke('db-connect', config),
  dbDisconnect: () => ipcRenderer.invoke('db-disconnect'),
  dbGetSavedConnection: () => ipcRenderer.invoke('db-get-saved-connection'),

  // Database metadata
  dbGetSchemas: () => ipcRenderer.invoke('db-get-schemas'),
  dbGetTables: (schemaName) => ipcRenderer.invoke('db-get-tables', schemaName),
  dbGetTableColumns: (schemaName, tableName) => ipcRenderer.invoke('db-get-table-columns', schemaName, tableName),
  dbGetIndexes: (schemaName) => ipcRenderer.invoke('db-get-indexes', schemaName),
  dbGetRoles: () => ipcRenderer.invoke('db-get-roles'),
  dbGetForeignKeys: (schemaName) => ipcRenderer.invoke('db-get-foreign-keys', schemaName),
  dbGetTableData: (schemaName, tableName, limit, offset, orderBy, orderDirection, filters) => ipcRenderer.invoke('db-get-table-data', schemaName, tableName, limit, offset, orderBy, orderDirection, filters),
  dbGetTableCount: (schemaName, tableName) => ipcRenderer.invoke('db-get-table-count', schemaName, tableName),
  dbGetColumnUniqueValues: (schemaName, tableName, columnName) => ipcRenderer.invoke('db-get-column-unique-values', schemaName, tableName, columnName),

  // CRUD operations
  dbInsertRow: (schemaName, tableName, rowData) => ipcRenderer.invoke('db-insert-row', schemaName, tableName, rowData),
  dbUpdateRow: (schemaName, tableName, primaryKey, rowData) => ipcRenderer.invoke('db-update-row', schemaName, tableName, primaryKey, rowData),
  dbDeleteRow: (schemaName, tableName, primaryKey) => ipcRenderer.invoke('db-delete-row', schemaName, tableName, primaryKey),
  dbGetPrimaryKey: (schemaName, tableName) => ipcRenderer.invoke('db-get-primary-key', schemaName, tableName),

  // pg-boss jobs
  dbGetPgBossJobs: (schemaName, stateFilter) => ipcRenderer.invoke('db-get-pgboss-jobs', schemaName, stateFilter),
  dbGetPgBossJobDetail: (schemaName, jobId) => ipcRenderer.invoke('db-get-pgboss-job-detail', schemaName, jobId),

  // Platform info
  platform: process.platform,
  arch: process.arch,

  // Migration management
  migrationGetSources: () => ipcRenderer.invoke('migration-get-sources'),
  migrationAddSource: (path) => ipcRenderer.invoke('migration-add-source', path),
  migrationRemoveSource: (path) => ipcRenderer.invoke('migration-remove-source', path),
  migrationSelectDirectory: () => ipcRenderer.invoke('migration-select-directory'),
  migrationListFiles: (sourcePath) => ipcRenderer.invoke('migration-list-files', sourcePath),
  migrationReadFile: (filePath) => ipcRenderer.invoke('migration-read-file', filePath),

  // UI Preferences
  uiGetTableView: () => ipcRenderer.invoke('ui-get-table-view'),
  uiSetTableView: (view) => ipcRenderer.invoke('ui-set-table-view', view),
});

contextBridge.exposeInMainWorld('isElectron', true);

