/**
 * Lana AI Database Visualizer - Main Application
 */

let currentSchema = 'public';
let currentTable = null;
let currentView = 'welcome';
let relationshipsNetwork = null;
let relationshipsData = null; // Store nodes and edges data
let focusedTableNode = null; // Currently focused table node
let tableViewMode = 'grid'; // 'grid' or 'list'
let tableSearchQuery = ''; // Current search query
let allTables = []; // Store all tables for filtering
let selectedRowIndices = new Set(); // Track selected rows for multi-delete
let selectAllItems = false; // Flag to indicate if all items across all pages are selected

// Initialize app
document.addEventListener('DOMContentLoaded', () => {
  initializeApp();
});

async function initializeApp() {
  setupEventListeners();
  
  // Load saved view preference
  tableViewMode = await window.electronAPI.uiGetTableView() || 'grid';
  updateViewToggleButtons();
  
  // Check for saved connection and prepopulate form
  const savedConnection = await window.electronAPI.dbGetSavedConnection();
  if (savedConnection) {
    // Prepopulate form with saved connection
    populateConnectionForm(savedConnection);
    // Try to auto-connect if we have saved connection (user will need to enter password)
    // For now, just show the modal pre-filled
    showConnectionModal();
  } else {
    // Use defaults from LANA-AI PostgreSQL configuration
    populateConnectionForm({
      host: '127.0.0.1',
      port: 5432,
      database: 'lana_chef',
      user: 'redroostertechnologies',
      ssl: false
    });
    // Show connection modal on first launch with defaults
    showConnectionModal();
  }
}

function setupEventListeners() {
  // Connection modal
  document.getElementById('connectBtn').addEventListener('click', () => {
    showConnectionModal();
  });

  document.getElementById('connectionForm').addEventListener('submit', handleConnect);
  document.getElementById('cancelConnection').addEventListener('click', hideConnectionModal);
  document.getElementById('disconnectBtn').addEventListener('click', handleDisconnect);
  document.getElementById('refreshAllBtn').addEventListener('click', handleRefreshAll);

  // Navigation
  document.querySelectorAll('.nav-link').forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const view = e.target.getAttribute('data-view');
      switchView(view);
    });
  });

  // Schema selector
  document.getElementById('schemaSelector').addEventListener('change', (e) => {
    currentSchema = e.target.value;
    loadTables(currentSchema);
  });

  // Table view toggle
  document.getElementById('gridViewBtn').addEventListener('click', () => {
    switchTableView('grid');
  });

  document.getElementById('listViewBtn').addEventListener('click', () => {
    switchTableView('list');
  });

  // Table search
  document.getElementById('tableSearchInput').addEventListener('input', (e) => {
    tableSearchQuery = e.target.value.toLowerCase().trim();
    renderTables();
  });

  document.getElementById('relationshipSchemaSelector').addEventListener('change', (e) => {
    currentSchema = e.target.value;
    loadRelationships(currentSchema);
  });

  document.getElementById('indexesSchemaSelector').addEventListener('change', (e) => {
    currentSchema = e.target.value;
    loadIndexes(currentSchema);
  });

  document.getElementById('jobsSchemaSelector').addEventListener('change', () => {
    loadPgBossJobs();
  });

  document.getElementById('jobsStateFilter').addEventListener('change', () => {
    loadPgBossJobs();
  });

  document.getElementById('refreshJobs').addEventListener('click', () => {
    loadPgBossJobs();
  });

  document.getElementById('closeJobDetailBtn').addEventListener('click', () => {
    document.getElementById('jobDetailModal').style.display = 'none';
  });

  // Column filter modal event listeners
  document.getElementById('applyFilterBtn').addEventListener('click', applyColumnFilter);
  document.getElementById('clearFilterBtn').addEventListener('click', clearColumnFilter);
  document.getElementById('cancelFilterBtn').addEventListener('click', hideColumnFilterModal);
  
  // Update filter value field visibility based on operator
  document.getElementById('filterOperator').addEventListener('change', async (e) => {
    const valueField = document.getElementById('filterValueField');
    const uniqueValuesField = document.getElementById('filterUniqueValuesField');
    const operator = e.target.value;
    if (operator === 'is_null' || operator === 'is_not_null') {
      valueField.style.display = 'none';
      uniqueValuesField.style.display = 'none';
    } else {
      valueField.style.display = 'flex';
      // Reload unique values if we have a current filter column
      if (currentFilterColumn && currentTable) {
        const column = tableColumns.find(col => col.column_name === currentFilterColumn);
        if (column) {
          await reloadUniqueValues(currentFilterColumn, column);
        }
      }
    }
  });

  // Table detail navigation
  document.getElementById('backToTables').addEventListener('click', () => {
    switchView('tables');
  });

  // Tab switching
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const tab = e.target.getAttribute('data-tab');
      switchTab(tab);
      
      // If switching to relationships tab and we have a current table, load relationships
      if (tab === 'relationships' && currentTable) {
        loadTableRelationships(currentTable.schema, currentTable.name);
      }
    });
  });

  // Refresh buttons
  document.getElementById('refreshData').addEventListener('click', () => {
    if (currentTable) {
      loadTableData(currentTable.schema, currentTable.name, false);
    }
  });

  document.getElementById('clearAllFiltersBtn').addEventListener('click', () => {
    columnFilters = {};
    if (currentTable) {
      currentPage = 1;
      loadTableData(currentTable.schema, currentTable.name, false);
    }
  });

  // Data editing buttons
  document.getElementById('addRowBtn').addEventListener('click', () => {
    if (currentTable) {
      showEditRowModal(null);
    }
  });

  // Undo/Redo buttons
  document.getElementById('undoBtn').addEventListener('click', performUndo);
  document.getElementById('redoBtn').addEventListener('click', performRedo);

  // Delete selected rows button
  document.getElementById('deleteSelectedBtn').addEventListener('click', deleteSelectedRows);

  // Keyboard shortcuts for undo/redo
  document.addEventListener('keydown', (e) => {
    // Undo: Ctrl+Z (or Cmd+Z on Mac)
    if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
      const undoBtn = document.getElementById('undoBtn');
      if (undoBtn && !undoBtn.disabled && currentView === 'tableDetail') {
        e.preventDefault();
        performUndo();
      }
    }
    // Redo: Ctrl+Y or Ctrl+Shift+Z (or Cmd+Shift+Z on Mac)
    if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) {
      const redoBtn = document.getElementById('redoBtn');
      if (redoBtn && !redoBtn.disabled && currentView === 'tableDetail') {
        e.preventDefault();
        performRedo();
      }
    }
  });

  document.getElementById('refreshRelationships').addEventListener('click', () => {
    loadRelationships(currentSchema);
  });

  document.getElementById('clearTableFocusBtn').addEventListener('click', () => {
    clearTableFocus();
  });

  // Graph zoom controls
  document.getElementById('zoomInBtn').addEventListener('click', () => {
    if (relationshipsNetwork) {
      const scale = relationshipsNetwork.getScale();
      relationshipsNetwork.moveTo({ scale: Math.min(scale * 1.2, 2.0) });
      updateZoomLevel();
    }
  });

  document.getElementById('zoomOutBtn').addEventListener('click', () => {
    if (relationshipsNetwork) {
      const scale = relationshipsNetwork.getScale();
      relationshipsNetwork.moveTo({ scale: Math.max(scale * 0.8, 0.3) });
      updateZoomLevel();
    }
  });

  document.getElementById('resetZoomBtn').addEventListener('click', () => {
    if (relationshipsNetwork) {
      relationshipsNetwork.fit({
        animation: {
          duration: 500,
          easingFunction: 'easeInOutQuad'
        }
      });
      updateZoomLevel();
    }
  });

  // Migration management
  document.getElementById('manageMigrationSourcesBtn').addEventListener('click', showMigrationSourcesModal);
  document.getElementById('closeMigrationSourcesModal').addEventListener('click', hideMigrationSourcesModal);
  document.getElementById('addMigrationSourceBtn').addEventListener('click', handleAddMigrationSource);
  document.getElementById('backToMigrations').addEventListener('click', () => {
    switchView('migrations');
  });

  // Keyboard shortcut for refresh (Cmd/Ctrl+R)
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'r') {
      // Only prevent default and refresh if we're connected
      const refreshBtn = document.getElementById('refreshAllBtn');
      if (refreshBtn && refreshBtn.style.display !== 'none') {
        e.preventDefault();
        handleRefreshAll();
      }
    }
  });
}

// Connection Management
function populateConnectionForm(config) {
  if (config.host) document.getElementById('dbHost').value = config.host;
  if (config.port) document.getElementById('dbPort').value = config.port;
  if (config.database) document.getElementById('dbDatabase').value = config.database;
  if (config.user) document.getElementById('dbUser').value = config.user;
  if (config.ssl !== undefined) document.getElementById('dbSSL').checked = config.ssl;
  // Password is never saved, so leave it empty
}

function showConnectionModal() {
  document.getElementById('connectionModal').style.display = 'flex';
  document.getElementById('connectionError').classList.remove('show');
}

function hideConnectionModal() {
  document.getElementById('connectionModal').style.display = 'none';
  document.getElementById('connectionError').classList.remove('show');
}

async function handleConnect(e) {
  e.preventDefault();
  const errorDiv = document.getElementById('connectionError');
  errorDiv.classList.remove('show');

  const config = {
    host: document.getElementById('dbHost').value,
    port: parseInt(document.getElementById('dbPort').value),
    database: document.getElementById('dbDatabase').value,
    user: document.getElementById('dbUser').value,
    password: document.getElementById('dbPassword').value || '', // Empty string for trust authentication
    ssl: document.getElementById('dbSSL').checked
  };

  try {
    const result = await window.electronAPI.dbConnect(config);
    if (result.success) {
      hideConnectionModal();
      document.getElementById('disconnectBtn').style.display = 'block';
      document.getElementById('refreshAllBtn').style.display = 'block';
      await loadInitialData();
      switchView('schemas');
    } else {
      errorDiv.textContent = result.error || 'Connection failed';
      errorDiv.classList.add('show');
    }
  } catch (error) {
    errorDiv.textContent = error.message || 'Connection failed';
    errorDiv.classList.add('show');
  }
}

async function handleDisconnect() {
  try {
    await window.electronAPI.dbDisconnect();
    document.getElementById('disconnectBtn').style.display = 'none';
    document.getElementById('refreshAllBtn').style.display = 'none';
    switchView('welcome');
    clearAllData();
  } catch (error) {
    console.error('Disconnect error:', error);
  }
}

async function handleRefreshAll() {
  const refreshBtn = document.getElementById('refreshAllBtn');
  refreshBtn.classList.add('refreshing');
  refreshBtn.disabled = true;

  try {
    // Refresh based on current view
    switch (currentView) {
      case 'schemas':
        await loadSchemas();
        break;
      case 'tables':
        await loadTables(currentSchema);
        break;
      case 'tableDetail':
        if (currentTable) {
          await loadTableDetail(currentTable.schema, currentTable.name);
          // If relationships tab is active, load relationships
          const relationshipsTab = document.querySelector('[data-tab="relationships"]');
          if (relationshipsTab && relationshipsTab.classList.contains('active')) {
            await loadTableRelationships(currentTable.schema, currentTable.name);
          }
        }
        break;
      case 'relationships':
        await loadRelationships(currentSchema);
        break;
      case 'roles':
        await loadRoles();
        break;
      case 'indexes':
        await loadIndexes(currentSchema);
        break;
      case 'jobs':
        await loadPgBossJobs();
        break;
      case 'migrations':
        await loadMigrations();
        break;
      case 'migrationDetail':
        if (currentMigration) {
          await loadMigrationDetail(currentMigration);
        }
        break;
      default:
        // If on welcome or unknown view, refresh everything
        await loadInitialData();
        break;
    }
  } catch (error) {
    console.error('Refresh error:', error);
    alert('Error refreshing data: ' + error.message);
  } finally {
    refreshBtn.classList.remove('refreshing');
    refreshBtn.disabled = false;
  }
}

// View Management
function switchView(viewName) {
  // Hide all views
  document.querySelectorAll('.view').forEach(view => {
    view.style.display = 'none';
  });

  // Update nav links
  document.querySelectorAll('.nav-link').forEach(link => {
    link.classList.remove('active');
  });

  // Show selected view
  const viewElement = document.getElementById(`${viewName}View`);
  if (viewElement) {
    viewElement.style.display = 'flex';
    currentView = viewName;

    // Update active nav link
    const navLink = document.querySelector(`[data-view="${viewName}"]`);
    if (navLink) {
      navLink.classList.add('active');
    }

    // Load data for the view
    loadViewData(viewName);
  }
}

function loadViewData(viewName) {
  switch (viewName) {
    case 'schemas':
      loadSchemas();
      break;
    case 'tables':
      loadTables(currentSchema);
      break;
    case 'relationships':
      loadRelationships(currentSchema);
      break;
    case 'roles':
      loadRoles();
      break;
    case 'indexes':
      loadIndexes(currentSchema);
      break;
    case 'jobs':
      loadPgBossJobs();
      break;
  }
}

// Data Loading Functions
async function loadInitialData() {
  await loadSchemas();
  await loadRoles();
}

async function loadSchemas() {
  try {
    const schemas = await window.electronAPI.dbGetSchemas();
    const schemasList = document.getElementById('schemasList');
    schemasList.innerHTML = '';

    schemas.forEach(schema => {
      const card = document.createElement('div');
      card.className = 'card';
      card.innerHTML = `
        <h3>${schema}</h3>
        <p>Schema</p>
      `;
      card.addEventListener('click', () => {
        currentSchema = schema;
        switchView('tables');
      });
      schemasList.appendChild(card);
    });

    // Update schema selectors
    updateSchemaSelectors(schemas);
  } catch (error) {
    console.error('Error loading schemas:', error);
  }
}

function updateSchemaSelectors(schemas) {
  const selectors = [
    document.getElementById('schemaSelector'),
    document.getElementById('relationshipSchemaSelector'),
    document.getElementById('indexesSchemaSelector')
  ];

  selectors.forEach(selector => {
    if (selector) {
      selector.innerHTML = '';
      schemas.forEach(schema => {
        const option = document.createElement('option');
        option.value = schema;
        option.textContent = schema;
        if (schema === currentSchema) {
          option.selected = true;
        }
        selector.appendChild(option);
      });
    }
  });
}

async function loadTables(schemaName) {
  try {
    const tables = await window.electronAPI.dbGetTables(schemaName);
    allTables = tables; // Store all tables for filtering
    tableSearchQuery = ''; // Reset search when loading new schema
    document.getElementById('tableSearchInput').value = '';
    renderTables();
  } catch (error) {
    console.error('Error loading tables:', error);
  }
}

function renderTables() {
  const tablesList = document.getElementById('tablesList');
  tablesList.innerHTML = '';

  // Filter tables based on search query
  let filteredTables = allTables;
  if (tableSearchQuery) {
    filteredTables = allTables.filter(table => 
      table.table_name.toLowerCase().includes(tableSearchQuery) ||
      table.table_type.toLowerCase().includes(tableSearchQuery)
    );
  }

  if (filteredTables.length === 0) {
    tablesList.innerHTML = '<p style="color: var(--text-secondary);">No tables found' + 
      (tableSearchQuery ? ' matching your search.' : ' in this schema.') + '</p>';
    return;
  }

  // Apply view mode class
  tablesList.className = tableViewMode === 'list' ? 'table-list' : 'card-grid';

  filteredTables.forEach(table => {
    const item = document.createElement('div');
    item.className = tableViewMode === 'list' ? 'table-list-item' : 'card';
    
    if (tableViewMode === 'list') {
      item.innerHTML = `
        <div class="table-list-item-content">
          <h3>${table.table_name}</h3>
          <span class="table-type-badge">${table.table_type}</span>
        </div>
      `;
    } else {
      item.innerHTML = `
        <h3>${table.table_name}</h3>
        <p>${table.table_type}</p>
      `;
    }
    
    item.addEventListener('click', () => {
      currentTable = { schema: currentSchema, name: table.table_name };
      loadTableDetail(currentSchema, table.table_name);
    });
    tablesList.appendChild(item);
  });
}

async function switchTableView(mode) {
  tableViewMode = mode;
  await window.electronAPI.uiSetTableView(mode);
  updateViewToggleButtons();
  renderTables();
}

function updateViewToggleButtons() {
  const gridBtn = document.getElementById('gridViewBtn');
  const listBtn = document.getElementById('listViewBtn');
  
  if (tableViewMode === 'grid') {
    gridBtn.classList.add('active');
    listBtn.classList.remove('active');
  } else {
    gridBtn.classList.remove('active');
    listBtn.classList.add('active');
  }
}

async function loadTableDetail(schemaName, tableName) {
  currentTable = { schema: schemaName, name: tableName };
  document.getElementById('tableDetailTitle').textContent = `${schemaName}.${tableName}`;
  switchView('tableDetail');

  // Load columns
  await loadTableColumns(schemaName, tableName);

  // Load data (this now also loads columns for editing)
  await loadTableData(schemaName, tableName, true);

  // Load relationships
  await loadTableRelationships(schemaName, tableName);

  // Load indexes
  await loadTableIndexes(schemaName, tableName);
}

async function loadTableColumns(schemaName, tableName) {
  try {
    const columns = await window.electronAPI.dbGetTableColumns(schemaName, tableName);
    const tbody = document.getElementById('columnsTableBody');
    tbody.innerHTML = '';

    columns.forEach(col => {
      const row = document.createElement('tr');
      row.innerHTML = `
        <td><strong>${col.column_name}</strong></td>
        <td>${col.data_type}${col.character_maximum_length ? `(${col.character_maximum_length})` : ''}</td>
        <td>${col.is_nullable === 'YES' ? 'Yes' : 'No'}</td>
        <td>${col.column_default || '-'}</td>
      `;
      tbody.appendChild(row);
    });
  } catch (error) {
    console.error('Error loading columns:', error);
  }
}


async function loadTableRelationships(schemaName, tableName) {
  try {
    const foreignKeys = await window.electronAPI.dbGetForeignKeys(schemaName);
    
    // Filter relationships for this table
    const incomingRelationships = foreignKeys.filter(fk => fk.foreign_table_name === tableName);
    const outgoingRelationships = foreignKeys.filter(fk => fk.table_name === tableName);
    
    // Render incoming relationships
    const incomingContainer = document.getElementById('tableDetailIncomingRelationships');
    if (incomingRelationships.length === 0) {
      incomingContainer.innerHTML = '<div class="no-relationships">No incoming relationships</div>';
    } else {
      incomingContainer.innerHTML = incomingRelationships.map(fk => `
        <div class="relationship-item">
          <div class="relationship-item-header">
            <strong>${fk.table_name}</strong>
            <span style="color: var(--text-secondary); font-size: 0.875rem; margin-left: 0.5rem;">references this table</span>
          </div>
          <div class="relationship-item-details">
            <div class="relationship-column">
              <strong>${fk.table_name}.${fk.column_name}</strong> → 
              <strong>${fk.foreign_table_name}.${fk.foreign_column_name}</strong>
            </div>
            <div class="relationship-column" style="font-size: 0.75rem; color: var(--text-secondary); margin-top: 0.25rem;">
              Constraint: <code>${fk.constraint_name}</code>
            </div>
          </div>
        </div>
      `).join('');
    }
    
    // Render outgoing relationships
    const outgoingContainer = document.getElementById('tableDetailOutgoingRelationships');
    if (outgoingRelationships.length === 0) {
      outgoingContainer.innerHTML = '<div class="no-relationships">No outgoing relationships</div>';
    } else {
      outgoingContainer.innerHTML = outgoingRelationships.map(fk => `
        <div class="relationship-item">
          <div class="relationship-item-header">
            <strong>${fk.foreign_table_name}</strong>
            <span style="color: var(--text-secondary); font-size: 0.875rem; margin-left: 0.5rem;">referenced by this table</span>
          </div>
          <div class="relationship-item-details">
            <div class="relationship-column">
              <strong>${fk.table_name}.${fk.column_name}</strong> → 
              <strong>${fk.foreign_table_name}.${fk.foreign_column_name}</strong>
            </div>
            <div class="relationship-column" style="font-size: 0.75rem; color: var(--text-secondary); margin-top: 0.25rem;">
              Constraint: <code>${fk.constraint_name}</code>
            </div>
          </div>
        </div>
      `).join('');
    }
  } catch (error) {
    console.error('Error loading table relationships:', error);
    document.getElementById('tableDetailIncomingRelationships').innerHTML = 
      `<div class="no-relationships" style="color: var(--danger);">Error loading relationships: ${error.message}</div>`;
    document.getElementById('tableDetailOutgoingRelationships').innerHTML = '';
  }
}

async function loadTableIndexes(schemaName, tableName) {
  try {
    const allIndexes = await window.electronAPI.dbGetIndexes(schemaName);
    const tableIndexes = allIndexes.filter(idx => idx.tablename === tableName);
    const tbody = document.getElementById('indexesTableBody');
    tbody.innerHTML = '';

    if (tableIndexes.length === 0) {
      tbody.innerHTML = '<tr><td colspan="3" style="text-align: center; padding: 2rem; color: var(--text-secondary);">No indexes found</td></tr>';
      return;
    }

    tableIndexes.forEach(idx => {
      const row = document.createElement('tr');
      row.innerHTML = `
        <td><strong>${idx.indexname}</strong></td>
        <td><code style="color: var(--accent);">${idx.indexdef}</code></td>
        <td>${idx.is_unique ? 'Yes' : 'No'}</td>
      `;
      tbody.appendChild(row);
    });
  } catch (error) {
    console.error('Error loading indexes:', error);
  }
}

async function loadRelationships(schemaName) {
  try {
    const foreignKeys = await window.electronAPI.dbGetForeignKeys(schemaName);
    const tables = await window.electronAPI.dbGetTables(schemaName);
    
    // Store original foreign keys data for detail view
    relationshipsData = {
      tables: tables.map(t => t.table_name),
      foreignKeys: foreignKeys,
      schema: schemaName
    };
    
    // Create nodes and edges for vis-network
    const nodes = [];
    const edges = [];
    const nodeMap = new Map();

    // Create nodes for all tables
    tables.forEach((table, index) => {
      const nodeId = `table_${table.table_name}`;
      nodes.push({
        id: nodeId,
        label: table.table_name,
        tableName: table.table_name, // Store original table name
        shape: 'box',
        color: {
          background: '#4a9eff',
          border: '#2d5aa0',
          highlight: {
            background: '#5baaff',
            border: '#3d6ab0'
          }
        },
        font: { color: '#ffffff', size: 14 }
      });
      nodeMap.set(table.table_name, nodeId);
    });

    // Create edges for foreign keys
    const edgeIdMap = new Map(); // Track edge IDs to prevent duplicates
    foreignKeys.forEach((fk, index) => {
      const fromId = nodeMap.get(fk.table_name);
      const toId = nodeMap.get(fk.foreign_table_name);
      
      if (fromId && toId) {
        // Create unique edge ID - use constraint name if available (should be unique in PostgreSQL)
        // Otherwise create a composite ID with all relevant fields
        let edgeId;
        if (fk.constraint_name) {
          edgeId = `edge_${fk.constraint_name}`;
        } else {
          // Fallback: use table names, columns, and index to ensure uniqueness
          edgeId = `edge_${fk.table_name}_${fk.foreign_table_name}_${fk.column_name}_${fk.foreign_column_name}_${index}`;
        }
        
        // Ensure absolute uniqueness by appending counter if duplicate found
        let uniqueEdgeId = edgeId;
        let counter = 0;
        while (edgeIdMap.has(uniqueEdgeId)) {
          uniqueEdgeId = `${edgeId}_dup${counter}`;
          counter++;
        }
        edgeIdMap.set(uniqueEdgeId, true);
        
        edges.push({
          id: uniqueEdgeId,
          from: fromId,
          to: toId,
          label: `${fk.column_name} → ${fk.foreign_column_name}`,
          foreignKey: fk, // Store FK data for detail view
          arrows: 'to',
          color: {
            color: '#888',
            highlight: '#4a9eff'
          },
          font: { color: '#b0b0b0', size: 11, align: 'middle' },
          smooth: {
            type: 'curvedCW',
            roundness: 0.2
          }
        });
      }
    });

    // Create network
    const container = document.getElementById('relationshipsGraph');
    
    // Check if vis-network is available
    if (typeof vis === 'undefined' || !vis.Network) {
      container.innerHTML = '<div style="display: flex; align-items: center; justify-content: center; height: 100%; color: var(--danger); padding: 2rem;">Error: vis-network library not loaded. Please refresh the page.</div>';
      console.error('vis-network library not loaded');
      return;
    }
    
    // Check if we have data to display
    if (nodes.length === 0) {
      container.innerHTML = '<div style="display: flex; align-items: center; justify-content: center; height: 100%; color: var(--text-secondary);">No tables found in this schema</div>';
      if (relationshipsNetwork) {
        relationshipsNetwork.destroy();
        relationshipsNetwork = null;
      }
      return;
    }
    
    console.log(`Creating network with ${nodes.length} nodes and ${edges.length} edges`);
    const data = { nodes, edges };
    const options = {
      nodes: {
        shape: 'box',
        margin: 10,
        widthConstraint: {
          maximum: 200
        },
        font: {
          color: '#ffffff',
          size: 14,
          face: 'Arial'
        },
        borderWidth: 2,
        shadow: true
      },
      edges: {
        arrows: {
          to: {
            enabled: true,
            scaleFactor: 1.2,
            type: 'arrow'
          }
        },
        font: {
          align: 'middle',
          color: '#b0b0b0',
          size: 11
        },
        color: {
          color: '#888',
          highlight: '#4a9eff',
          hover: '#5baaff'
        },
        smooth: {
          type: 'curvedCW',
          roundness: 0.2
        },
        width: 2,
        shadow: true
      },
      layout: {
        hierarchical: {
          enabled: false
        },
        improvedLayout: true,
        randomSeed: 2
      },
      physics: {
        enabled: true,
        stabilization: {
          enabled: true,
          iterations: 200,
          fit: true,
          updateInterval: 25,
          onlyDynamicEdges: false,
          updateClustering: false
        },
        barnesHut: {
          gravitationalConstant: -2000,
          centralGravity: 0.1,
          springLength: 200,
          springConstant: 0.04,
          damping: 0.09,
          avoidOverlap: 0.5
        },
        maxVelocity: 50,
        minVelocity: 0.1,
        solver: 'barnesHut',
        timestep: 0.5
      },
      interaction: {
        dragNodes: true,
        dragView: true,
        zoomView: true,
        zoomSpeed: 0.5,
        hover: true,
        tooltipDelay: 100,
        keyboard: {
          enabled: true,
          speed: { x: 10, y: 10, zoom: 0.02 },
          bindToWindow: true
        },
        navigationButtons: false, // We'll use custom buttons
        selectConnectedEdges: true
      },
      configure: {
        enabled: false
      }
    };

    if (relationshipsNetwork) {
      relationshipsNetwork.destroy();
    }
    
    // Clear any previous content
    container.innerHTML = '';
    
    relationshipsNetwork = new vis.Network(container, data, options);

    // Stop physics after stabilization to prevent random movement
    let stabilizationTimeout;
    relationshipsNetwork.once('stabilizationEnd', () => {
      // Disable physics immediately
      relationshipsNetwork.setOptions({ physics: false });
      // Also disable after a short delay to ensure it stays off
      clearTimeout(stabilizationTimeout);
      stabilizationTimeout = setTimeout(() => {
        relationshipsNetwork.setOptions({ physics: false });
      }, 100);
    });
    
    // Fallback: disable physics after a maximum wait time
    setTimeout(() => {
      if (relationshipsNetwork) {
        relationshipsNetwork.setOptions({ physics: false });
      }
    }, 5000);
    
    // Handle errors
    relationshipsNetwork.on('error', (error) => {
      console.error('Network error:', error);
      container.innerHTML = `<div style="display: flex; align-items: center; justify-content: center; height: 100%; color: var(--danger);">Error rendering graph: ${error.message || 'Unknown error'}</div>`;
    });

    // Update zoom level display
    updateZoomLevel();

    // Listen for zoom events to update zoom level display
    relationshipsNetwork.on('zoom', () => {
      updateZoomLevel();
    });


    // Ensure physics stays disabled when interacting
    relationshipsNetwork.on('dragStart', () => {
      relationshipsNetwork.setOptions({ physics: false });
    });
    
    relationshipsNetwork.on('dragEnd', () => {
      relationshipsNetwork.setOptions({ physics: false });
      updateZoomLevel();
    });

    // Handle node click to focus on table relationships
    relationshipsNetwork.on('click', (params) => {
      // Ensure physics is disabled
      relationshipsNetwork.setOptions({ physics: false });
      if (params.nodes.length > 0) {
        const nodeId = params.nodes[0];
        const node = relationshipsNetwork.body.data.nodes.get(nodeId);
        if (node && node.tableName) {
          // If clicking the same node that's already focused, deselect it
          if (focusedTableNode === node.tableName) {
            clearTableFocus();
          } else {
            focusOnTable(node.tableName);
          }
        }
      }
    });

    // Add double-click to fit
    relationshipsNetwork.on('doubleClick', (params) => {
      if (params.nodes.length > 0) {
        const nodeId = params.nodes[0];
        // Focus on selected node
        relationshipsNetwork.focus(nodeId, {
          scale: 1.5,
          animation: {
            duration: 500,
            easingFunction: 'easeInOutQuad'
          }
        });
      } else {
        // Fit all nodes
        relationshipsNetwork.fit({
          animation: {
            duration: 500,
            easingFunction: 'easeInOutQuad'
          }
        });
      }
      updateZoomLevel();
    });
    
    // Clear any previous focus
    focusedTableNode = null;
    document.getElementById('clearTableFocusBtn').style.display = 'none';
    document.getElementById('tableFocusDetail').style.display = 'none';
  } catch (error) {
    console.error('Error loading relationships:', error);
    const container = document.getElementById('relationshipsGraph');
    if (container) {
      container.innerHTML = `<div style="display: flex; align-items: center; justify-content: center; height: 100%; color: var(--danger); padding: 2rem;">Error loading relationships: ${error.message || 'Unknown error'}</div>`;
    }
    focusedTableNode = null;
    document.getElementById('clearTableFocusBtn').style.display = 'none';
    document.getElementById('tableFocusDetail').style.display = 'none';
  }
}

async function loadPgBossJobs() {
  try {
    const schemaName = document.getElementById('jobsSchemaSelector').value;
    const stateFilter = document.getElementById('jobsStateFilter').value;
    const tbody = document.getElementById('jobsTableBody');
    
    tbody.innerHTML = '<tr><td colspan="9" style="text-align: center; padding: 2rem;">Loading jobs...</td></tr>';
    
    const result = await window.electronAPI.dbGetPgBossJobs(schemaName, stateFilter);
    
    if (result.error) {
      tbody.innerHTML = `<tr><td colspan="9" style="text-align: center; padding: 2rem; color: var(--danger);">${result.error}</td></tr>`;
      return;
    }
    
    tbody.innerHTML = '';
    
    if (result.jobs.length === 0) {
      tbody.innerHTML = '<tr><td colspan="9" style="text-align: center; padding: 2rem; color: var(--text-secondary);">No jobs found</td></tr>';
      return;
    }
    
    result.jobs.forEach(job => {
      const tr = document.createElement('tr');
      tr.className = 'job-row';
      
      const formatDate = (dateStr) => {
        if (!dateStr) return '-';
        const date = new Date(dateStr);
        return date.toLocaleString();
      };
      
      const getStateBadge = (state) => {
        const badges = {
          'created': '<span style="color: #4CAF50;">●</span>',
          'retry': '<span style="color: #FF9800;">●</span>',
          'active': '<span style="color: #2196F3;">●</span>',
          'completed': '<span style="color: #4CAF50;">●</span>',
          'expired': '<span style="color: #9E9E9E;">●</span>',
          'cancelled': '<span style="color: #F44336;">●</span>',
          'failed': '<span style="color: #F44336;">●</span>'
        };
        return badges[state] || '<span>●</span>';
      };
      
      tr.innerHTML = `
        <td>${job.id}</td>
        <td><strong>${job.name || '-'}</strong></td>
        <td>${getStateBadge(job.state)} ${job.state}</td>
        <td>${job.priority || '-'}</td>
        <td>${formatDate(job.createdon)}</td>
        <td>${formatDate(job.startedon)}</td>
        <td>${formatDate(job.completedon)}</td>
        <td>${job.retrycount || 0}${job.retrylimit ? ` / ${job.retrylimit}` : ''}</td>
        <td><button class="btn btn-small btn-primary view-job-btn" data-job-id="${job.id}">View Details</button></td>
      `;
      
      tbody.appendChild(tr);
    });
    
    // Add event listeners to view job buttons
    document.querySelectorAll('.view-job-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const jobId = e.target.getAttribute('data-job-id');
        await showJobDetail(schemaName, jobId);
      });
    });
    
  } catch (error) {
    console.error('Error loading pg-boss jobs:', error);
    const tbody = document.getElementById('jobsTableBody');
    tbody.innerHTML = `<tr><td colspan="9" style="text-align: center; padding: 2rem; color: var(--danger);">Error: ${error.message}</td></tr>`;
  }
}

async function showJobDetail(schemaName, jobId) {
  try {
    const modal = document.getElementById('jobDetailModal');
    const title = document.getElementById('jobDetailTitle');
    const content = document.getElementById('jobDetailContent');
    
    title.textContent = `Job Details - ID: ${jobId}`;
    content.innerHTML = '<p>Loading job details...</p>';
    modal.style.display = 'flex';
    
    const result = await window.electronAPI.dbGetPgBossJobDetail(schemaName, jobId);
    
    if (result.error || !result.job) {
      content.innerHTML = `<p style="color: var(--danger);">Error: ${result.error || 'Job not found'}</p>`;
      return;
    }
    
    const job = result.job;
    
    const formatDate = (dateStr) => {
      if (!dateStr) return 'N/A';
      const date = new Date(dateStr);
      return date.toLocaleString();
    };
    
    const formatJSON = (obj) => {
      if (!obj) return 'N/A';
      try {
        return JSON.stringify(obj, null, 2);
      } catch (e) {
        return String(obj);
      }
    };
    
    content.innerHTML = `
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; margin-bottom: 1.5rem;">
        <div>
          <strong>Job Name:</strong><br>
          <span>${job.name || 'N/A'}</span>
        </div>
        <div>
          <strong>State:</strong><br>
          <span style="text-transform: capitalize;">${job.state || 'N/A'}</span>
        </div>
        <div>
          <strong>Priority:</strong><br>
          <span>${job.priority !== null ? job.priority : 'N/A'}</span>
        </div>
        <div>
          <strong>Created:</strong><br>
          <span>${formatDate(job.createdon)}</span>
        </div>
        <div>
          <strong>Started:</strong><br>
          <span>${formatDate(job.startedon)}</span>
        </div>
        <div>
          <strong>Completed:</strong><br>
          <span>${formatDate(job.completedon)}</span>
        </div>
        <div>
          <strong>Retry Count:</strong><br>
          <span>${job.retrycount || 0}${job.retrylimit ? ` / ${job.retrylimit}` : ''}</span>
        </div>
        <div>
          <strong>Retry Delay:</strong><br>
          <span>${job.retrydelay ? `${job.retrydelay}ms` : 'N/A'}</span>
        </div>
        ${job.singletonkey ? `
        <div>
          <strong>Singleton Key:</strong><br>
          <span>${job.singletonkey}</span>
        </div>
        ` : ''}
        ${job.expirein ? `
        <div>
          <strong>Expires In:</strong><br>
          <span>${job.expirein}ms</span>
        </div>
        ` : ''}
      </div>
      
      <div style="margin-bottom: 1.5rem;">
        <strong>Job Data (Input):</strong>
        <pre style="background: var(--bg-tertiary); padding: 1rem; border-radius: 4px; overflow-x: auto; max-height: 200px; overflow-y: auto;">${formatJSON(job.data)}</pre>
      </div>
      
      ${job.output ? `
      <div style="margin-bottom: 1.5rem;">
        <strong>Job Output:</strong>
        <pre style="background: var(--bg-tertiary); padding: 1rem; border-radius: 4px; overflow-x: auto; max-height: 200px; overflow-y: auto;">${formatJSON(job.output)}</pre>
      </div>
      ` : ''}
      
      ${job.on_complete ? `
      <div>
        <strong>On Complete:</strong><br>
        <span>${job.on_complete}</span>
      </div>
      ` : ''}
    `;
    
  } catch (error) {
    console.error('Error loading job detail:', error);
    const content = document.getElementById('jobDetailContent');
    content.innerHTML = `<p style="color: var(--danger);">Error: ${error.message}</p>`;
  }
}

let currentFilterColumn = null;
let currentFilterColumnElement = null;
let currentFilterButton = null;

async function showColumnFilter(columnName, column, thElement, filterBtn) {
  currentFilterColumn = columnName;
  currentFilterColumnElement = thElement;
  currentFilterButton = filterBtn;
  
  const modal = document.getElementById('columnFilterModal');
  const title = document.getElementById('columnFilterTitle');
  const operatorSelect = document.getElementById('filterOperator');
  const valueInput = document.getElementById('filterValue');
  const valueField = document.getElementById('filterValueField');
  const uniqueValuesField = document.getElementById('filterUniqueValuesField');
  const uniqueValuesList = document.getElementById('filterUniqueValuesList');
  
  title.textContent = `Filter: ${columnName}`;
  
  // Clear unique values list
  uniqueValuesList.innerHTML = '<div class="loading-text">Loading unique values...</div>';
  uniqueValuesField.style.display = 'none';
  
  // Set current filter values if exists
  if (columnFilters[columnName]) {
    operatorSelect.value = columnFilters[columnName].operator;
    valueInput.value = columnFilters[columnName].value || '';
  } else {
    operatorSelect.value = 'equals';
    valueInput.value = '';
  }
  
  // Show/hide value field based on operator
  const operator = operatorSelect.value;
  if (operator === 'is_null' || operator === 'is_not_null') {
    valueField.style.display = 'none';
    uniqueValuesField.style.display = 'none';
  } else {
    valueField.style.display = 'flex';
    // Load unique values using helper function
    await reloadUniqueValues(columnName, column);
  }
  
  modal.style.display = 'flex';
  valueInput.focus();
}

// Helper function to reload unique values
async function reloadUniqueValues(columnName, column) {
  const uniqueValuesField = document.getElementById('filterUniqueValuesField');
  const uniqueValuesList = document.getElementById('filterUniqueValuesList');
  const valueInput = document.getElementById('filterValue');
  
  if (!currentTable) return;
  
  uniqueValuesList.innerHTML = '<div class="loading-text">Loading unique values...</div>';
  uniqueValuesField.style.display = 'block';
  
  try {
    const uniqueValues = await window.electronAPI.dbGetColumnUniqueValues(
      currentTable.schema,
      currentTable.name,
      columnName
    );
    
    uniqueValuesList.innerHTML = '';
    
    if (uniqueValues.length === 0) {
      uniqueValuesList.innerHTML = '<div class="no-values-text">No unique values found</div>';
    } else if (uniqueValues.length >= 1000) {
      uniqueValuesList.innerHTML = '<div class="warning-text">Too many unique values (1000+). Showing first 1000.</div>';
      uniqueValues.slice(0, 1000).forEach(value => {
        const valueItem = document.createElement('div');
        valueItem.className = 'unique-value-item';
        valueItem.textContent = String(value);
        valueItem.title = String(value);
        valueItem.addEventListener('click', () => {
          valueInput.value = String(value);
          valueInput.focus();
          uniqueValuesList.querySelectorAll('.unique-value-item').forEach(item => {
            item.classList.remove('selected');
          });
          valueItem.classList.add('selected');
        });
        uniqueValuesList.appendChild(valueItem);
      });
    } else {
      uniqueValues.forEach(value => {
        const valueItem = document.createElement('div');
        valueItem.className = 'unique-value-item';
        valueItem.textContent = String(value);
        valueItem.title = String(value);
        valueItem.addEventListener('click', () => {
          valueInput.value = String(value);
          valueInput.focus();
          uniqueValuesList.querySelectorAll('.unique-value-item').forEach(item => {
            item.classList.remove('selected');
          });
          valueItem.classList.add('selected');
        });
        uniqueValuesList.appendChild(valueItem);
      });
    }
    
    // Highlight current value if it matches a unique value
    if (valueInput.value) {
      const currentValue = valueInput.value;
      uniqueValuesList.querySelectorAll('.unique-value-item').forEach(item => {
        if (item.textContent === currentValue) {
          item.classList.add('selected');
        }
      });
    }
  } catch (error) {
    console.error('Error loading unique values:', error);
    uniqueValuesList.innerHTML = `<div class="error-text">Error loading unique values: ${error.message}</div>`;
  }
}

function hideColumnFilterModal() {
  document.getElementById('columnFilterModal').style.display = 'none';
  currentFilterColumn = null;
  currentFilterColumnElement = null;
  currentFilterButton = null;
}

async function applyColumnFilter() {
  const operator = document.getElementById('filterOperator').value;
  const value = document.getElementById('filterValue').value;
  
  if (!currentFilterColumn) return;
  
  // For null checks, value is not needed
  if (operator === 'is_null' || operator === 'is_not_null') {
    columnFilters[currentFilterColumn] = { operator, value: null };
  } else if (value === '') {
    // Clear filter if value is empty
    delete columnFilters[currentFilterColumn];
  } else {
    columnFilters[currentFilterColumn] = { operator, value };
  }
  
  // Update filter button appearance
  if (currentFilterButton) {
    if (columnFilters[currentFilterColumn]) {
      currentFilterButton.style.opacity = '1';
      currentFilterButton.style.color = 'var(--accent)';
    } else {
      currentFilterButton.style.opacity = '0.6';
      currentFilterButton.style.color = '';
    }
  }
  
  // Reset to page 1 and reload
  currentPage = 1;
  hideColumnFilterModal();
  
  if (currentTable) {
    await loadTableData(currentTable.schema, currentTable.name, false);
  }
}

function clearColumnFilter() {
  if (!currentFilterColumn) return;
  
  delete columnFilters[currentFilterColumn];
  
  // Update filter button appearance
  if (currentFilterButton) {
    currentFilterButton.style.opacity = '0.6';
    currentFilterButton.style.color = '';
  }
  
  // Reset to page 1 and reload
  currentPage = 1;
  hideColumnFilterModal();
  
  if (currentTable) {
    loadTableData(currentTable.schema, currentTable.name, false);
  }
}

async function loadRoles() {
  try {
    const roles = await window.electronAPI.dbGetRoles();
    const tbody = document.getElementById('rolesTableBody');
    tbody.innerHTML = '';

    roles.forEach(role => {
      const row = document.createElement('tr');
      row.innerHTML = `
        <td><strong>${role.rolname}</strong></td>
        <td>${role.rolsuper ? 'Yes' : 'No'}</td>
        <td>${role.rolcreaterole ? 'Yes' : 'No'}</td>
        <td>${role.rolcreatedb ? 'Yes' : 'No'}</td>
        <td>${role.rolcanlogin ? 'Yes' : 'No'}</td>
        <td>${role.rolreplication ? 'Yes' : 'No'}</td>
      `;
      tbody.appendChild(row);
    });
  } catch (error) {
    console.error('Error loading roles:', error);
  }
}

async function loadIndexes(schemaName) {
  try {
    const indexes = await window.electronAPI.dbGetIndexes(schemaName);
    const tbody = document.getElementById('indexesViewTableBody');
    tbody.innerHTML = '';

    if (indexes.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4" style="text-align: center; padding: 2rem; color: var(--text-secondary);">No indexes found</td></tr>';
      return;
    }

    indexes.forEach(idx => {
      const row = document.createElement('tr');
      row.innerHTML = `
        <td><strong>${idx.tablename}</strong></td>
        <td>${idx.indexname}</td>
        <td><code style="color: var(--accent);">${idx.indexdef}</code></td>
        <td>${idx.is_unique ? 'Yes' : 'No'}</td>
      `;
      tbody.appendChild(row);
    });
  } catch (error) {
    console.error('Error loading indexes:', error);
  }
}

// Tab Management
function switchTab(tabName) {
  // Hide all tabs
  document.querySelectorAll('.tab-content').forEach(tab => {
    tab.classList.remove('active');
  });
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.remove('active');
  });

  // Show selected tab
  const tabContent = document.getElementById(`${tabName}Tab`);
  const tabBtn = document.querySelector(`[data-tab="${tabName}"]`);
  
  if (tabContent) {
    tabContent.classList.add('active');
  }
  if (tabBtn) {
    tabBtn.classList.add('active');
  }
}

// Migration Management
let migrationSources = [];
let currentMigration = null;

async function loadMigrations() {
  try {
    migrationSources = await window.electronAPI.migrationGetSources();
    await renderMigrationSources();
    await renderMigrations();
  } catch (error) {
    console.error('Error loading migrations:', error);
  }
}

async function renderMigrationSources() {
  const container = document.getElementById('migrationSourcesList');
  if (migrationSources.length === 0) {
    container.innerHTML = '<p style="color: var(--text-secondary);">No migration sources configured. Click "Manage Sources" to add one.</p>';
    return;
  }

  container.innerHTML = migrationSources.map((source, index) => `
    <div class="migration-source-item">
      <span class="migration-source-path">${escapeHtml(source)}</span>
    </div>
  `).join('');
}

async function renderMigrations() {
  const container = document.getElementById('migrationsList');
  container.innerHTML = '';

  if (migrationSources.length === 0) {
    return;
  }

  // Load migrations from all sources
  const allMigrations = [];
  for (const source of migrationSources) {
    try {
      const result = await window.electronAPI.migrationListFiles(source);
      if (result.success) {
        result.files.forEach(file => {
          allMigrations.push({
            ...file,
            source: source
          });
        });
      }
    } catch (error) {
      console.error(`Error loading migrations from ${source}:`, error);
    }
  }

  if (allMigrations.length === 0) {
    container.innerHTML = '<p style="color: var(--text-secondary);">No migration files found in configured sources.</p>';
    return;
  }

  // Sort by filename
  allMigrations.sort((a, b) => a.name.localeCompare(b.name));

  allMigrations.forEach(migration => {
    const card = document.createElement('div');
    card.className = 'migration-card';
    card.innerHTML = `
      <h3>${escapeHtml(migration.name)}</h3>
      <div class="migration-meta">Source: <span style="word-break: break-all;">${escapeHtml(migration.source)}</span></div>
      <div class="migration-changes">
        <span class="migration-badge badge-new">Click to analyze</span>
      </div>
    `;
    card.addEventListener('click', () => {
      loadMigrationDetail(migration);
    });
    container.appendChild(card);
  });
}

async function loadMigrationDetail(migration) {
  currentMigration = migration;
  document.getElementById('migrationDetailTitle').textContent = migration.name;
  switchView('migrationDetail');

  try {
    // Read migration file
    const fileResult = await window.electronAPI.migrationReadFile(migration.path);
    if (!fileResult.success) {
      throw new Error(fileResult.error);
    }

    // Parse migration
    const changes = MigrationParser.parseMigration(fileResult.content);
    
    // Compare with database
    const comparison = await MigrationParser.compareWithDatabase(changes, window.electronAPI);

    // Render migration info
    renderMigrationInfo(migration, changes);
    
    // Render diff
    renderMigrationDiff(changes, comparison);
  } catch (error) {
    console.error('Error loading migration detail:', error);
    document.getElementById('migrationDiff').innerHTML = `
      <div style="color: var(--danger); padding: 1rem;">
        Error loading migration: ${error.message}
      </div>
    `;
  }
}

function renderMigrationInfo(migration, changes) {
  const container = document.getElementById('migrationInfo');
  const meta = {};
  changes.comments.forEach(comment => {
    meta[comment.key] = comment.value;
  });

  container.innerHTML = `
    <h3>Migration Information</h3>
    <div class="migration-info-item">
      <strong>File:</strong> ${migration.name}
    </div>
    <div class="migration-info-item">
      <strong>Source:</strong> ${migration.source}
    </div>
    ${meta.date ? `<div class="migration-info-item"><strong>Date:</strong> ${meta.date}</div>` : ''}
    ${meta.purpose ? `<div class="migration-info-item"><strong>Purpose:</strong> ${meta.purpose}</div>` : ''}
    ${meta.description ? `<div class="migration-info-item"><strong>Description:</strong> ${meta.description}</div>` : ''}
    <div class="migration-info-item">
      <strong>Changes:</strong>
      ${changes.tables.create.length} tables to create,
      ${changes.tables.alter.length} tables to modify,
      ${changes.tables.drop.length} tables to drop,
      ${changes.indexes.create.length} indexes to create,
      ${changes.indexes.drop.length} indexes to drop
    </div>
  `;
}

function renderMigrationDiff(changes, comparison) {
  const container = document.getElementById('migrationDiff');
  let html = '';

  // Tables section
  if (comparison.tables.new.length > 0 || comparison.tables.modified.length > 0 || comparison.tables.removed.length > 0) {
    html += '<div class="diff-section"><h4>Tables</h4>';
    
    if (comparison.tables.new.length > 0) {
      comparison.tables.new.forEach(table => {
        html += `
          <div class="diff-item new">
            <div class="diff-item-name">➕ New Table: ${table.fullName}</div>
            <div class="diff-item-details">This table will be created</div>
          </div>
        `;
      });
    }

    if (comparison.tables.modified.length > 0) {
      comparison.tables.modified.forEach(table => {
        html += `
          <div class="diff-item modified">
            <div class="diff-item-name">✏️ Modify Table: ${table.fullName}</div>
            <div class="diff-item-details">This table exists and will be modified</div>
          </div>
        `;
      });
    }

    if (comparison.tables.removed.length > 0) {
      comparison.tables.removed.forEach(table => {
        html += `
          <div class="diff-item removed">
            <div class="diff-item-name">🗑️ Remove Table: ${table.fullName}</div>
            <div class="diff-item-details">This table will be dropped</div>
          </div>
        `;
      });
    }

    html += '</div>';
  }

  // Indexes section
  if (comparison.indexes.new.length > 0 || comparison.indexes.removed.length > 0) {
    html += '<div class="diff-section"><h4>Indexes</h4>';
    
    if (comparison.indexes.new.length > 0) {
      comparison.indexes.new.forEach(index => {
        html += `
          <div class="diff-item new">
            <div class="diff-item-name">➕ New Index: ${index.fullName}</div>
            <div class="diff-item-details">Index on ${index.schema}.${index.table}</div>
          </div>
        `;
      });
    }

    if (comparison.indexes.removed.length > 0) {
      comparison.indexes.removed.forEach(index => {
        html += `
          <div class="diff-item removed">
            <div class="diff-item-name">🗑️ Remove Index: ${index.name}</div>
            <div class="diff-item-details">This index will be dropped</div>
          </div>
        `;
      });
    }

    html += '</div>';
  }

  // Functions section
  if (changes.functions.create.length > 0 || changes.functions.drop.length > 0) {
    html += '<div class="diff-section"><h4>Functions</h4>';
    
    changes.functions.create.forEach(func => {
      html += `
        <div class="diff-item new">
          <div class="diff-item-name">➕ New Function: ${func.name}</div>
        </div>
      `;
    });

    changes.functions.drop.forEach(func => {
      html += `
        <div class="diff-item removed">
          <div class="diff-item-name">🗑️ Remove Function: ${func.name}</div>
        </div>
      `;
    });

    html += '</div>';
  }

  // Triggers section
  if (changes.triggers.create.length > 0 || changes.triggers.drop.length > 0) {
    html += '<div class="diff-section"><h4>Triggers</h4>';
    
    changes.triggers.create.forEach(trigger => {
      html += `
        <div class="diff-item new">
          <div class="diff-item-name">➕ New Trigger: ${trigger.name}</div>
          <div class="diff-item-details">On ${trigger.schema}.${trigger.table}</div>
        </div>
      `;
    });

    changes.triggers.drop.forEach(trigger => {
      html += `
        <div class="diff-item removed">
          <div class="diff-item-name">🗑️ Remove Trigger: ${trigger.name}</div>
          <div class="diff-item-details">On ${trigger.schema}.${trigger.table}</div>
        </div>
      `;
    });

    html += '</div>';
  }

  if (html === '') {
    html = '<p style="color: var(--text-secondary); padding: 1rem;">No schema changes detected in this migration.</p>';
  }

  container.innerHTML = html;
}

async function showMigrationSourcesModal() {
  document.getElementById('migrationSourcesModal').style.display = 'flex';
  await renderMigrationSourcesModal();
}

function hideMigrationSourcesModal() {
  document.getElementById('migrationSourcesModal').style.display = 'none';
}

async function renderMigrationSourcesModal() {
  const container = document.getElementById('migrationSourcesListModal');
  migrationSources = await window.electronAPI.migrationGetSources();

  if (migrationSources.length === 0) {
    container.innerHTML = '<p style="color: var(--text-secondary); margin-bottom: 1rem;">No migration sources configured.</p>';
    return;
  }

  container.innerHTML = migrationSources.map(source => `
    <div class="migration-source-modal-item">
      <span class="migration-source-path">${escapeHtml(source)}</span>
      <button class="btn btn-small btn-danger" onclick="removeMigrationSource('${escapeHtml(source).replace(/'/g, "\\'")}')">Remove</button>
    </div>
  `).join('');
}

async function handleAddMigrationSource() {
  try {
    const result = await window.electronAPI.migrationSelectDirectory();
    if (result.success) {
      const addResult = await window.electronAPI.migrationAddSource(result.path);
      if (addResult.success) {
        await renderMigrationSourcesModal();
        await loadMigrations();
      } else {
        alert('Error adding source: ' + addResult.error);
      }
    }
  } catch (error) {
    console.error('Error adding migration source:', error);
    alert('Error adding migration source: ' + error.message);
  }
}

async function removeMigrationSource(sourcePath) {
  try {
    const result = await window.electronAPI.migrationRemoveSource(sourcePath);
    if (result.success) {
      await renderMigrationSourcesModal();
      await loadMigrations();
    } else {
      alert('Error removing source: ' + result.error);
    }
  } catch (error) {
    console.error('Error removing migration source:', error);
    alert('Error removing migration source: ' + error.message);
  }
}

// Make removeMigrationSource available globally for onclick handlers
window.removeMigrationSource = removeMigrationSource;

// Utility function to escape HTML
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Graph Zoom Level Display
function updateZoomLevel() {
  if (relationshipsNetwork) {
    const scale = relationshipsNetwork.getScale();
    const percentage = Math.round(scale * 100);
    document.getElementById('zoomLevel').textContent = `${percentage}%`;
  }
}

// Focus on a specific table and show its relationships
function focusOnTable(tableName) {
  if (!relationshipsNetwork || !relationshipsData) return;
  
  // Ensure physics is disabled before focusing
  relationshipsNetwork.setOptions({ physics: false });
  
  focusedTableNode = tableName;
  document.getElementById('clearTableFocusBtn').style.display = 'inline-block';
  document.getElementById('tableFocusDetail').style.display = 'block';
  
  // Get all connected tables (optimized with Set for O(1) lookups)
  const connectedTables = new Set([tableName]);
  const incomingRelationships = [];
  const outgoingRelationships = [];
  
  relationshipsData.foreignKeys.forEach(fk => {
    if (fk.table_name === tableName) {
      // Outgoing relationship (this table references another)
      connectedTables.add(fk.foreign_table_name);
      outgoingRelationships.push(fk);
    } else if (fk.foreign_table_name === tableName) {
      // Incoming relationship (another table references this one)
      connectedTables.add(fk.table_name);
      incomingRelationships.push(fk);
    }
  });
  
  // Use requestAnimationFrame to batch DOM updates
  requestAnimationFrame(() => {
  
  // Batch update nodes for better performance
  const nodes = relationshipsNetwork.body.data.nodes.get();
  const nodeUpdates = nodes.map(node => {
    if (node.tableName === tableName) {
      // Highlight the focused table
      return {
        id: node.id,
        color: {
          background: '#4a9eff',
          border: '#2d5aa0',
          highlight: {
            background: '#5baaff',
            border: '#3d6ab0'
          }
        },
        font: { color: '#ffffff', size: 16, face: 'Arial', bold: true },
        opacity: 1
      };
    } else if (connectedTables.has(node.tableName)) {
      // Connected tables - keep normal color
      return {
        id: node.id,
        color: {
          background: '#4a9eff',
          border: '#2d5aa0',
          highlight: {
            background: '#5baaff',
            border: '#3d6ab0'
          }
        },
        font: { color: '#ffffff', size: 14 },
        opacity: 1
      };
    } else {
      // Non-connected tables - make transparent (node and text)
      return {
        id: node.id,
        opacity: 0,
        font: { 
          color: '#ffffff', 
          size: 14,
          opacity: 0  // Make text transparent too
        }
      };
    }
  });
  
  // Batch update edges for better performance
  const edges = relationshipsNetwork.body.data.edges.get();
  const nodeMap = new Map(nodes.map(n => [n.id, n.tableName]));
  const edgeUpdates = edges.map(edge => {
    const fromTable = nodeMap.get(edge.from);
    const toTable = nodeMap.get(edge.to);
    
    if ((fromTable === tableName || toTable === tableName) || 
        (connectedTables.has(fromTable) && connectedTables.has(toTable))) {
      // Connected edge - highlight
      return {
        id: edge.id,
        color: {
          color: '#4a9eff',
          highlight: '#5baaff'
        },
        width: 3,
        opacity: 1
      };
    } else {
      // Non-connected edge - make transparent (edge and label)
      return {
        id: edge.id,
        opacity: 0,
        font: {
          color: '#b0b0b0',
          size: 11,
          opacity: 0  // Make edge label transparent too
        }
      };
    }
  });
  
    // Perform batch updates
    relationshipsNetwork.body.data.nodes.update(nodeUpdates);
    relationshipsNetwork.body.data.edges.update(edgeUpdates);
    
    // Focus the view on the selected table
    const nodeId = nodes.find(n => n.tableName === tableName)?.id;
    if (nodeId) {
      relationshipsNetwork.focus(nodeId, {
        scale: 1.8,
        animation: {
          duration: 300, // Reduced animation time for snappier feel
          easingFunction: 'easeInOutQuad'
        }
      });
      updateZoomLevel();
      
      // Ensure physics stays disabled after focus animation
      setTimeout(() => {
        if (relationshipsNetwork) {
          relationshipsNetwork.setOptions({ physics: false });
        }
      }, 400);
    }
    
    // Render detail view (non-blocking)
    renderTableFocusDetail(tableName, incomingRelationships, outgoingRelationships);
  });
}

function clearTableFocus() {
  if (!relationshipsNetwork || !relationshipsData) return;
  
  // Ensure physics is disabled
  relationshipsNetwork.setOptions({ physics: false });
  
  focusedTableNode = null;
  document.getElementById('clearTableFocusBtn').style.display = 'none';
  document.getElementById('tableFocusDetail').style.display = 'none';
  
  // Use requestAnimationFrame to batch DOM updates
  requestAnimationFrame(() => {
    // Batch reset all nodes to normal (full opacity) for better performance
    const nodes = relationshipsNetwork.body.data.nodes.get();
    const nodeResets = nodes.map(node => ({
      id: node.id,
      color: {
        background: '#4a9eff',
        border: '#2d5aa0',
        highlight: {
          background: '#5baaff',
          border: '#3d6ab0'
        }
      },
      font: { 
        color: '#ffffff', 
        size: 14,
        opacity: 1  // Reset text opacity
      },
      opacity: 1
    }));
    
    // Batch reset all edges to normal (full opacity) for better performance
    const edges = relationshipsNetwork.body.data.edges.get();
    const edgeResets = edges.map(edge => ({
      id: edge.id,
      color: {
        color: '#888',
        highlight: '#4a9eff'
      },
      width: 2,
      opacity: 1,
      font: {
        color: '#b0b0b0',
        size: 11,
        opacity: 1  // Reset edge label opacity
      }
    }));
    
    // Perform batch updates
    relationshipsNetwork.body.data.nodes.update(nodeResets);
    relationshipsNetwork.body.data.edges.update(edgeResets);
    
    // Fit all nodes
    relationshipsNetwork.fit({
      animation: {
        duration: 300, // Reduced animation time for snappier feel
        easingFunction: 'easeInOutQuad'
      }
    });
    updateZoomLevel();
    
    // Ensure physics stays disabled after fit
    setTimeout(() => {
      if (relationshipsNetwork) {
        relationshipsNetwork.setOptions({ physics: false });
      }
    }, 400);
  });
}

function renderTableFocusDetail(tableName, incoming, outgoing) {
  document.getElementById('focusedTableName').textContent = tableName;
  
  // Render incoming relationships
  const incomingContainer = document.getElementById('incomingRelationships');
  if (incoming.length === 0) {
    incomingContainer.innerHTML = '<div class="no-relationships">No incoming relationships</div>';
  } else {
    incomingContainer.innerHTML = incoming.map(fk => `
      <div class="relationship-item">
        <div class="relationship-item-header">${fk.table_name}</div>
        <div class="relationship-item-details">
          <div class="relationship-column">${fk.column_name} → ${fk.foreign_column_name}</div>
          <div class="relationship-column">Constraint: ${fk.constraint_name}</div>
        </div>
      </div>
    `).join('');
  }
  
  // Render outgoing relationships
  const outgoingContainer = document.getElementById('outgoingRelationships');
  if (outgoing.length === 0) {
    outgoingContainer.innerHTML = '<div class="no-relationships">No outgoing relationships</div>';
  } else {
    outgoingContainer.innerHTML = outgoing.map(fk => `
      <div class="relationship-item">
        <div class="relationship-item-header">${fk.foreign_table_name}</div>
        <div class="relationship-item-details">
          <div class="relationship-column">${fk.column_name} → ${fk.foreign_column_name}</div>
          <div class="relationship-column">Constraint: ${fk.constraint_name}</div>
        </div>
      </div>
    `).join('');
  }
}

// Data Editing Functions
let currentEditingRow = null;
let tableColumns = [];
let primaryKeyColumns = [];
let allTableRows = []; // Store all row data for inline editing
let currentSortColumn = null; // Current sort column
let currentSortDirection = 'DESC'; // Current sort direction ('ASC' or 'DESC')
let currentPage = 1; // Current page number (1-indexed)
let recordsPerPage = 25; // Number of records per page
let totalRecords = 0; // Total number of records in the table
let columnFilters = {}; // Store column filters: { columnName: { operator: '=', value: '...' } }

// Undo/Redo System
let undoHistory = [];
let redoHistory = [];
let undoHistoryIndex = -1;
const MAX_HISTORY_SIZE = 50;

async function loadTableColumnsForEditing(schemaName, tableName) {
  try {
    const columns = await window.electronAPI.dbGetTableColumns(schemaName, tableName);
    tableColumns = columns;

    // Get primary key columns
    primaryKeyColumns = await window.electronAPI.dbGetPrimaryKey(schemaName, tableName);

    return columns;
  } catch (error) {
    console.error('Error loading columns for editing:', error);
    return [];
  }
}

function showEditRowModal(existingRow) {
  currentEditingRow = existingRow;
  const modal = document.getElementById('editRowModal');
  const title = document.getElementById('editRowModalTitle');
  const form = document.getElementById('editRowForm');
  const fieldsContainer = document.getElementById('editRowFields');
  const errorDiv = document.getElementById('editRowError');

  // Clear previous error
  errorDiv.classList.remove('show');

  // Set modal title
  title.textContent = existingRow ? 'Edit Row' : 'Add New Row';

  // Clear previous fields
  fieldsContainer.innerHTML = '';

  // Create form fields for each column
  tableColumns.forEach(column => {
    const fieldDiv = document.createElement('div');
    fieldDiv.className = 'form-field';

    const label = document.createElement('label');
    label.textContent = `${column.column_name} (${column.data_type})`;
    if (primaryKeyColumns.includes(column.column_name)) {
      label.textContent += ' [Primary Key]';
      label.style.color = 'var(--accent)';
    }
    if (column.is_nullable === 'NO') {
      label.textContent += ' *';
      label.style.fontWeight = 'bold';
    }

    let input;
    const currentValue = existingRow ? existingRow[column.column_name] : '';

    // Create appropriate input type based on data type
    if (column.data_type.includes('boolean') || column.data_type.includes('bool')) {
      fieldDiv.className += ' checkbox-field';
      input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = currentValue === true || currentValue === 'true' || currentValue === 't';
      label.insertBefore(input, label.firstChild);
      const textSpan = document.createElement('span');
      textSpan.textContent = ` ${column.column_name} (${column.data_type})`;
      if (primaryKeyColumns.includes(column.column_name)) {
        textSpan.textContent += ' [Primary Key]';
        textSpan.style.color = 'var(--accent)';
      }
      if (column.is_nullable === 'NO') {
        textSpan.textContent += ' *';
        textSpan.style.fontWeight = 'bold';
      }
      label.appendChild(textSpan);
    } else if (column.data_type.includes('json') || column.data_type.includes('jsonb')) {
      // JSON/JSONB - create JSON editor container with buttons (modal uses form submit, so buttons are optional)
      const editorContainer = document.createElement('div');
      editorContainer.className = 'json-editor-container';
      editorContainer.style.width = '100%';
      editorContainer.style.minHeight = '300px';
      editorContainer.style.maxHeight = '500px';
      editorContainer.style.overflow = 'auto';
      
      input = editorContainer; // Use container as input reference
      input.name = column.column_name;
      
      // Initialize JSON editor after adding to DOM
      setTimeout(() => {
        if (typeof JSONEditor !== 'undefined') {
          try {
            let jsonValue;
            if (currentValue === null || currentValue === '') {
              jsonValue = {};
            } else if (typeof currentValue === 'object') {
              jsonValue = currentValue;
            } else {
              try {
                jsonValue = JSON.parse(currentValue);
              } catch (e) {
                jsonValue = {}; // Start with empty object if invalid
              }
            }

            const jsonEditor = new JSONEditor(editorContainer, {
              mode: 'code',
              modes: ['code', 'tree', 'text'],
              search: false,
              mainMenuBar: false,
              statusBar: true, // Enable status bar to show validation errors
              theme: 'ace/theme/tomorrow_night'
            });

            jsonEditor.set(jsonValue);
            editorContainer._jsonEditor = jsonEditor;
          } catch (e) {
            console.error('Error initializing JSON editor:', e);
          }
        } else {
          console.warn('JSONEditor not loaded, using textarea fallback');
          // Replace with textarea if JSONEditor not available
          const textarea = document.createElement('textarea');
          textarea.name = column.column_name;
          textarea.value = currentValue === null ? '' : (typeof currentValue === 'object' ? JSON.stringify(currentValue, null, 2) : String(currentValue));
          textarea.rows = 6;
          editorContainer.parentNode.replaceChild(textarea, editorContainer);
          input = textarea;
        }
      }, 50);
    } else if (column.data_type.includes('text') || column.data_type.includes('varchar') ||
               column.data_type.includes('char')) {
      if (column.character_maximum_length > 100 || column.data_type.includes('text')) {
        input = document.createElement('textarea');
        input.rows = column.data_type.includes('text') ? 4 : 2;
      } else {
        input = document.createElement('input');
        input.type = 'text';
      }
      input.value = currentValue || '';
      input.placeholder = column.column_default || '';
    } else if (column.data_type.includes('int') || column.data_type.includes('numeric') ||
               column.data_type.includes('decimal') || column.data_type.includes('float') ||
               column.data_type.includes('double')) {
      input = document.createElement('input');
      input.type = 'number';
      input.step = column.data_type.includes('int') ? '1' : 'any';
      input.value = currentValue || '';
      input.placeholder = column.column_default || '';
    } else if (column.data_type.includes('date') || column.data_type.includes('time')) {
      input = document.createElement('input');
      input.type = column.data_type.includes('time') && column.data_type.includes('date') ? 'datetime-local' :
                   column.data_type.includes('date') ? 'date' : 'time';
      input.value = currentValue || '';
    } else {
      // Default to text input for unknown types
      input = document.createElement('input');
      input.type = 'text';
      input.value = currentValue || '';
      input.placeholder = column.column_default || '';
    }

    input.name = column.column_name;
    input.required = column.is_nullable === 'NO' && !column.column_default;

    // Disable primary key fields when editing (can't change PK)
    if (existingRow && primaryKeyColumns.includes(column.column_name)) {
      input.disabled = true;
      input.style.opacity = '0.6';
    }

    fieldDiv.appendChild(label);
    fieldDiv.appendChild(input);
    fieldsContainer.appendChild(fieldDiv);
  });

  // Show modal
  modal.style.display = 'flex';

  // Focus first input
  setTimeout(() => {
    const firstInput = fieldsContainer.querySelector('input:not([disabled]), textarea:not([disabled])');
    if (firstInput) firstInput.focus();
  }, 100);
}

function hideEditRowModal() {
  // Clean up any JSONEditor instances
  const modal = document.getElementById('editRowModal');
  const jsonEditors = modal.querySelectorAll('.json-editor-container');
  jsonEditors.forEach(container => {
    if (container._jsonEditor) {
      try {
        container._jsonEditor.destroy();
      } catch (e) {
        // Editor might already be destroyed
      }
    }
  });

  document.getElementById('editRowModal').style.display = 'none';
  document.getElementById('editRowError').classList.remove('show');
  currentEditingRow = null;
}

// JSON Editor Modal Functions
let currentJsonEditor = null;
let currentJsonEditorData = null;

function showJsonEditorModal(rowIndex, columnName, column, currentValue) {
  const modal = document.getElementById('jsonEditorModal');
  const title = document.getElementById('jsonEditorModalTitle');
  const container = document.getElementById('jsonEditorContainer');
  const errorDiv = document.getElementById('jsonEditorError');

  // Set title
  title.textContent = `Edit ${columnName} (${column.data_type})`;

  // Clear previous content and error
  container.innerHTML = '';
  errorDiv.classList.remove('show');
  errorDiv.textContent = '';

  // Parse current value first - handle both objects (from PostgreSQL) and strings
  let jsonValue;
  console.log('Loading JSON editor with value:', currentValue, 'Type:', typeof currentValue, 'IsArray:', Array.isArray(currentValue));
  
  if (currentValue === null || currentValue === undefined || currentValue === '') {
    // For null/empty, start with empty object
    jsonValue = {};
  } else if (typeof currentValue === 'object') {
    // Already parsed object or array from PostgreSQL
    // Deep clone to avoid reference issues
    jsonValue = JSON.parse(JSON.stringify(currentValue));
  } else if (typeof currentValue === 'string') {
    // String that needs parsing - could be JSON string from database
    const trimmed = currentValue.trim();
    if (trimmed === '' || trimmed === 'null') {
      jsonValue = {};
    } else {
      try {
        jsonValue = JSON.parse(trimmed);
      } catch (e) {
        console.warn('Failed to parse JSON string:', trimmed, 'Error:', e);
        // If parsing fails, try to show the raw string in a text field
        // But for now, start with empty object and show error
        jsonValue = {};
        errorDiv.textContent = 'Warning: Could not parse existing JSON. Starting with empty object.';
        errorDiv.classList.add('show');
      }
    }
  } else {
    // Fallback for other types (number, boolean, etc.) - wrap in object
    console.warn('Unexpected value type for JSON column:', typeof currentValue, currentValue);
    jsonValue = { value: currentValue };
  }

  console.log('Parsed JSON value:', jsonValue, 'Type:', typeof jsonValue, 'Stringified:', JSON.stringify(jsonValue));

  // Store current editing context
  currentJsonEditorData = {
    rowIndex: rowIndex,
    columnName: columnName,
    column: column,
    originalValue: currentValue
  };

  // Show modal first so container has dimensions
  modal.style.display = 'flex';

  // Clean up any existing editor
  if (currentJsonEditor) {
    try {
      currentJsonEditor.destroy();
    } catch (e) {
      // Ignore destroy errors
    }
    currentJsonEditor = null;
  }

  // Initialize JSON editor after modal is shown and container is visible
  // Use a longer delay to ensure container is fully rendered and has dimensions
  const initializeEditor = (retryCount = 0) => {
    if (typeof JSONEditor === 'undefined') {
      errorDiv.textContent = 'JSONEditor library not loaded';
      errorDiv.classList.add('show');
      return;
    }

    // Ensure container is visible and has dimensions
    if (container.offsetWidth === 0 || container.offsetHeight === 0) {
      if (retryCount < 5) {
        console.warn(`Container has no dimensions (attempt ${retryCount + 1}), waiting...`);
        setTimeout(() => initializeEditor(retryCount + 1), 200);
        return;
      } else {
        console.warn('Container still has no dimensions after retries, proceeding anyway...');
      }
    }

    try {
      // Create JSON editor
      const editorOptions = {
        mode: 'code',
        modes: ['code', 'tree', 'text'],
        search: false,
        mainMenuBar: false,
        statusBar: true,
        theme: 'ace/theme/tomorrow_night',
        onError: function(error) {
          console.error('JSON Editor Error:', error);
          errorDiv.textContent = 'JSON Error: ' + error.toString();
          errorDiv.classList.add('show');
        },
        onChange: function() {
          // Clear error on change
          errorDiv.classList.remove('show');
        }
      };

      currentJsonEditor = new JSONEditor(container, editorOptions);
      
      // Set value with retry logic
      const setValueWithRetry = (value, valueRetryCount = 0) => {
        try {
          console.log(`Setting JSON value (attempt ${valueRetryCount + 1}):`, value);
          currentJsonEditor.set(value);
          
          // Verify the value was set correctly
          setTimeout(() => {
            try {
              const verifyValue = currentJsonEditor.get();
              console.log('Verified JSON value in editor:', verifyValue);
            } catch (e) {
              console.warn('Could not verify JSON value:', e);
            }
          }, 100);
        } catch (e) {
          console.error(`Error setting JSON value (attempt ${valueRetryCount + 1}):`, e);
          if (valueRetryCount < 2) {
            // Retry up to 2 more times
            setTimeout(() => setValueWithRetry(value, valueRetryCount + 1), 200);
          } else {
            errorDiv.textContent = 'Error setting JSON value: ' + e.message;
            errorDiv.classList.add('show');
          }
        }
      };

      // Set the value
      setValueWithRetry(jsonValue);
      
      // Focus the editor after a delay
      setTimeout(() => {
        if (currentJsonEditor && currentJsonEditor.aceEditor) {
          currentJsonEditor.aceEditor.focus();
        }
      }, 300);
    } catch (e) {
      console.error('Error initializing JSON editor:', e);
      errorDiv.textContent = 'Error initializing JSON editor: ' + e.message;
      errorDiv.classList.add('show');
    }
  };

  setTimeout(() => initializeEditor(), 150);
}

function hideJsonEditorModal() {
  const modal = document.getElementById('jsonEditorModal');
  const errorDiv = document.getElementById('jsonEditorError');

  // Clean up JSON editor
  if (currentJsonEditor) {
    try {
      currentJsonEditor.destroy();
    } catch (e) {
      // Editor might already be destroyed
    }
    currentJsonEditor = null;
  }

  modal.style.display = 'none';
  errorDiv.classList.remove('show');
  currentJsonEditorData = null;
}

async function saveJsonEditorModal() {
  if (!currentJsonEditor || !currentJsonEditorData) return;

  const errorDiv = document.getElementById('jsonEditorError');
  errorDiv.classList.remove('show');

  try {
    // Get and validate JSON value
    const jsonValue = currentJsonEditor.get();
    
    // Save the value
    await saveCellValue(
      currentJsonEditorData.rowIndex,
      currentJsonEditorData.columnName,
      jsonValue,
      currentJsonEditorData.originalValue
    );

    // Close modal on success
    hideJsonEditorModal();
  } catch (err) {
    // Invalid JSON - show error
    errorDiv.textContent = 'Invalid JSON: ' + err.message;
    errorDiv.classList.add('show');
  }
}

async function handleEditRowSubmit(e) {
  e.preventDefault();

  if (!currentTable) return;

  const formData = new FormData(e.target);
  const rowData = {};

  // Collect form data
  for (let [key, value] of formData.entries()) {
    // Handle checkboxes
    const input = e.target.querySelector(`[name="${key}"]`);
    if (input && input.type === 'checkbox') {
      rowData[key] = input.checked;
    } else if (input && input.type === 'number') {
      rowData[key] = value === '' ? null : Number(value);
    } else if (input && input._jsonEditor) {
      // Handle JSONEditor
      try {
        rowData[key] = input._jsonEditor.get();
      } catch (err) {
        alert(`Invalid JSON in ${key}: ${err.message}`);
        return;
      }
    } else {
      rowData[key] = value === '' ? null : value;
    }
  }
  
  // Also handle JSON fields that might not be in FormData (JSONEditor containers)
  tableColumns.forEach(column => {
    if ((column.data_type.includes('json') || column.data_type.includes('jsonb')) && !rowData[column.column_name]) {
      const jsonContainer = e.target.querySelector(`[name="${column.column_name}"].json-editor-container`);
      if (jsonContainer && jsonContainer._jsonEditor) {
        try {
          rowData[column.column_name] = jsonContainer._jsonEditor.get();
        } catch (err) {
          alert(`Invalid JSON in ${column.column_name}: ${err.message}`);
          return;
        }
      }
    }
  });

  // Handle checkboxes that aren't checked (FormData doesn't include unchecked checkboxes)
  tableColumns.forEach(column => {
    if (column.data_type.includes('boolean') || column.data_type.includes('bool')) {
      const checkbox = e.target.querySelector(`[name="${column.column_name}"]`);
      if (checkbox && checkbox.type === 'checkbox' && !formData.has(column.column_name)) {
        rowData[column.column_name] = false;
      }
    }
  });

  try {
    let result;
    if (currentEditingRow) {
      // Update existing row
      const primaryKey = {};
      primaryKeyColumns.forEach(col => {
        primaryKey[col] = currentEditingRow[col];
      });

      result = await window.electronAPI.dbUpdateRow(currentTable.schema, currentTable.name, primaryKey, rowData);
    } else {
      // Insert new row
      result = await window.electronAPI.dbInsertRow(currentTable.schema, currentTable.name, rowData);
    }

    if (result.success) {
      hideEditRowModal();
      // Refresh data to show changes and reset undo/redo
      await loadTableData(currentTable.schema, currentTable.name, false);
    } else {
      const errorDiv = document.getElementById('editRowError');
      errorDiv.textContent = result.error || 'Operation failed';
      errorDiv.classList.add('show');
    }
  } catch (error) {
    const errorDiv = document.getElementById('editRowError');
    errorDiv.textContent = error.message || 'Operation failed';
    errorDiv.classList.add('show');
  }
}

function showDeleteConfirmation(rowData) {
  const modal = document.getElementById('confirmDeleteModal');
  const message = document.getElementById('confirmDeleteMessage');

  // Create a descriptive message
  const pkValues = primaryKeyColumns.map(col => `${col}: ${rowData[col]}`).join(', ');
  message.textContent = `Are you sure you want to delete this row? This action cannot be undone.\n\nPrimary Key: ${pkValues}`;

  // Store the row data for deletion
  modal._rowData = rowData;

  modal.style.display = 'flex';
}

function hideDeleteConfirmation() {
  const modal = document.getElementById('confirmDeleteModal');
  modal.style.display = 'none';
  modal._rowData = null;
}

async function confirmDelete() {
  const modal = document.getElementById('confirmDeleteModal');
  const rowData = modal._rowData;

  if (!rowData || !currentTable) return;

  try {
    const primaryKey = {};
    primaryKeyColumns.forEach(col => {
      primaryKey[col] = rowData[col];
    });

    const result = await window.electronAPI.dbDeleteRow(currentTable.schema, currentTable.name, primaryKey);

    if (result.success) {
      hideDeleteConfirmation();
      // Refresh data to show changes
      await loadTableData(currentTable.schema, currentTable.name, false);
    } else {
      alert('Delete failed: ' + (result.error || 'Unknown error'));
    }
  } catch (error) {
    alert('Delete failed: ' + error.message);
  }
}

// Enhanced table data loading with editing capabilities
async function loadTableData(schemaName, tableName, resetPage = false) {
  try {
    // Load columns for editing
    await loadTableColumnsForEditing(schemaName, tableName);

    // Reset to page 1 if loading a new table or explicitly requested
    if (resetPage || !currentTable || currentTable.schema !== schemaName || currentTable.name !== tableName) {
      currentPage = 1;
      currentTable = { schema: schemaName, name: tableName };
    }

    // Reset undo/redo history when loading new data
    undoHistory = [];
    redoHistory = [];
    undoHistoryIndex = -1;
    updateUndoRedoButtons();

    const count = await window.electronAPI.dbGetTableCount(schemaName, tableName);
    totalRecords = count;
    const totalPages = Math.ceil(totalRecords / recordsPerPage);
    
    // Ensure currentPage is within valid range
    if (currentPage > totalPages && totalPages > 0) {
      currentPage = totalPages;
    }
    if (currentPage < 1) {
      currentPage = 1;
    }
    
    // Update row count display
    const startRecord = totalRecords === 0 ? 0 : (currentPage - 1) * recordsPerPage + 1;
    const endRecord = Math.min(currentPage * recordsPerPage, totalRecords);
    document.getElementById('rowCount').textContent = `Showing ${startRecord.toLocaleString()}-${endRecord.toLocaleString()} of ${totalRecords.toLocaleString()} rows`;

    // Set default sort to created_at DESC if no sort is set and column exists
    if (!currentSortColumn) {
      // Check if created_at column exists (case-insensitive)
      const createdAtColumn = tableColumns.find(col => col.column_name.toLowerCase() === 'created_at');
      if (createdAtColumn) {
        // Use the actual column name from the database (preserves case)
        currentSortColumn = createdAtColumn.column_name;
        currentSortDirection = 'DESC';
      }
    }

    // Calculate offset
    const offset = (currentPage - 1) * recordsPerPage;
    const result = await window.electronAPI.dbGetTableData(schemaName, tableName, recordsPerPage, offset, currentSortColumn, currentSortDirection, columnFilters);
    
    // Update pagination controls
    updatePaginationControls(totalPages);
    const thead = document.getElementById('dataTableHead');
    const tbody = document.getElementById('dataTableBody');

    thead.innerHTML = '';
    tbody.innerHTML = '';

    // Store all rows data
    allTableRows = result.rows.map(row => ({ ...row }));

    // Get all column names
    let allColumnNames = [];
    if (result.rows.length > 0) {
      allColumnNames = Object.keys(result.rows[0]);
    } else if (tableColumns.length > 0) {
      allColumnNames = tableColumns.map(col => col.column_name);
    }

    // Sort columns: ID first, then created_at, updated_at, then rest alphabetically
    const columnOrder = ['id', 'created_at', 'updated_at'];
    const sortedColumnNames = [];
    const remainingColumns = [];

    // Add priority columns in order
    columnOrder.forEach(colName => {
      const found = allColumnNames.find(c => c.toLowerCase() === colName);
      if (found) {
        sortedColumnNames.push(found); // Use original case from database
      }
    });

    // Add remaining columns alphabetically
    allColumnNames.forEach(col => {
      const lowerCol = col.toLowerCase();
      if (!columnOrder.includes(lowerCol)) {
        remainingColumns.push(col);
      }
    });
    remainingColumns.sort((a, b) => a.localeCompare(b));

    const columnNames = [...sortedColumnNames, ...remainingColumns];

    if (result.rows.length === 0) {
      // Create header with checkbox, actions, then columns
      const headerRow = document.createElement('tr');
      
      // Add checkbox column header
      const checkboxTh = document.createElement('th');
      checkboxTh.style.width = '40px';
      checkboxTh.style.textAlign = 'center';
      headerRow.appendChild(checkboxTh);

      // Add actions column header at start
      const actionsTh = document.createElement('th');
      actionsTh.textContent = 'Actions';
      actionsTh.style.width = '120px';
      headerRow.appendChild(actionsTh);

      // Add data column headers (no sorting for empty table)
      columnNames.forEach(key => {
        const th = document.createElement('th');
        const column = tableColumns.find(col => col.column_name === key);
        
        const headerContent = document.createElement('div');
        headerContent.style.display = 'flex';
        headerContent.style.flexDirection = 'column';
        headerContent.style.gap = '2px';
        
        const nameSpan = document.createElement('span');
        nameSpan.textContent = key;
        headerContent.appendChild(nameSpan);
        
        if (column && column.data_type) {
          const typeSpan = document.createElement('span');
          typeSpan.className = 'column-type';
          typeSpan.textContent = column.data_type;
          headerContent.appendChild(typeSpan);
        }
        
        th.appendChild(headerContent);
        headerRow.appendChild(th);
      });

      thead.appendChild(headerRow);

      // Calculate colspan: checkbox (1) + actions (1) + data columns
      const colspan = 2 + columnNames.length;
      tbody.innerHTML = `<tr><td colspan="${colspan}" style="text-align: center; padding: 2rem; color: var(--text-secondary);">No data found</td></tr>`;
      updateDeleteSelectedButton();
      return;
    }

    // Reset selected rows when loading new data (unless select all is active)
    if (!selectAllItems) {
      selectedRowIndices.clear();
    }
    // Note: Don't clear columnFilters - they should persist across page loads
    updateDeleteSelectedButton();

    // Create header with checkbox, actions, then columns
    const headerRow = document.createElement('tr');
    
    // Add checkbox column header with select all functionality
    const checkboxTh = document.createElement('th');
    checkboxTh.style.width = '40px';
    checkboxTh.style.textAlign = 'center';
    checkboxTh.style.position = 'relative';
    
    const selectAllContainer = document.createElement('div');
    selectAllContainer.style.position = 'relative';
    selectAllContainer.style.display = 'inline-block';
    
    const selectAllCheckbox = document.createElement('input');
    selectAllCheckbox.type = 'checkbox';
    selectAllCheckbox.className = 'select-all-checkbox';
    selectAllCheckbox.title = 'Select All';
    selectAllCheckbox.checked = selectAllItems; // Set initial state
    
    // Create dropdown menu for select all options
    const selectAllMenu = document.createElement('div');
    selectAllMenu.className = 'select-all-menu';
    selectAllMenu.style.display = 'none';
    selectAllMenu.innerHTML = `
      <div class="select-all-menu-item" data-action="page">
        <span>Select current page (${result.rows.length} items)</span>
      </div>
      <div class="select-all-menu-item" data-action="all">
        <span>Select all items (${totalRecords.toLocaleString()} items)</span>
      </div>
    `;
    
    // Show menu on checkbox click
    selectAllCheckbox.addEventListener('click', (e) => {
      e.stopPropagation();
      if (selectAllItems) {
        // If all items are selected, unselect them
        selectAllItems = false;
        selectedRowIndices.clear();
        selectAllCheckbox.checked = false;
        // Uncheck all visible checkboxes
        const checkboxes = tbody.querySelectorAll('.row-select-checkbox');
        checkboxes.forEach(checkbox => {
          checkbox.checked = false;
          const tr = checkbox.closest('tr');
          tr.classList.remove('selected-row');
        });
        updateDeleteSelectedButton();
      } else {
        // Show menu to choose between page or all
        const menuVisible = selectAllMenu.style.display === 'block';
        selectAllMenu.style.display = menuVisible ? 'none' : 'block';
      }
    });
    
    // Handle menu item clicks
    selectAllMenu.querySelectorAll('.select-all-menu-item').forEach(item => {
      item.addEventListener('click', async (e) => {
        e.stopPropagation();
        const action = item.getAttribute('data-action');
        selectAllMenu.style.display = 'none';
        
        if (action === 'page') {
          // Select all items on current page
          selectAllItems = false;
          selectedRowIndices.clear();
          const checkboxes = tbody.querySelectorAll('.row-select-checkbox');
          checkboxes.forEach(checkbox => {
            checkbox.checked = true;
            const rowIndex = parseInt(checkbox.closest('tr').dataset.rowIndex);
            selectedRowIndices.add(rowIndex);
            const tr = checkbox.closest('tr');
            tr.classList.add('selected-row');
          });
          selectAllCheckbox.checked = true;
        } else if (action === 'all') {
          // Select all items across all pages
          selectAllItems = true;
          selectedRowIndices.clear(); // Clear individual selections
          selectAllCheckbox.checked = true;
          // Don't check individual checkboxes - we're selecting all, not just visible ones
          const checkboxes = tbody.querySelectorAll('.row-select-checkbox');
          checkboxes.forEach(checkbox => {
            checkbox.checked = false;
            const tr = checkbox.closest('tr');
            tr.classList.remove('selected-row');
          });
        }
        updateDeleteSelectedButton();
      });
    });
    
    // Close menu when clicking outside
    document.addEventListener('click', (e) => {
      if (!selectAllContainer.contains(e.target)) {
        selectAllMenu.style.display = 'none';
      }
    });
    
    selectAllContainer.appendChild(selectAllCheckbox);
    selectAllContainer.appendChild(selectAllMenu);
    checkboxTh.appendChild(selectAllContainer);
    headerRow.appendChild(checkboxTh);

    // Add actions column header at start
    const actionsTh = document.createElement('th');
    actionsTh.textContent = 'Actions';
    actionsTh.style.width = '120px';
    headerRow.appendChild(actionsTh);

    // Add data column headers with sorting
    columnNames.forEach(key => {
      const th = document.createElement('th');
      th.className = 'sortable-header';
      th.dataset.column = key;
      
      const column = tableColumns.find(col => col.column_name === key);
      
      // Create header content container
      const headerContent = document.createElement('div');
      headerContent.style.display = 'flex';
      headerContent.style.flexDirection = 'column';
      headerContent.style.gap = '2px';
      
      // Create container for column name
      const nameContainer = document.createElement('div');
      nameContainer.style.display = 'flex';
      nameContainer.style.alignItems = 'center';
      nameContainer.style.gap = '4px';
      nameContainer.style.cursor = 'pointer';
      
      const nameSpan = document.createElement('span');
      nameSpan.textContent = key;
      nameContainer.appendChild(nameSpan);
      
      // Add sort indicator
      const sortIndicator = document.createElement('span');
      sortIndicator.className = 'sort-indicator';
      if (currentSortColumn === key) {
        sortIndicator.textContent = currentSortDirection === 'ASC' ? '↑' : '↓';
        sortIndicator.style.visibility = 'visible';
        th.classList.add('sorted');
        th.classList.add(currentSortDirection === 'ASC' ? 'sort-asc' : 'sort-desc');
      } else {
        sortIndicator.textContent = '↕';
        sortIndicator.style.visibility = 'hidden';
      }
      nameContainer.appendChild(sortIndicator);
      
      // Add filter button (hide for JSON/JSONB columns)
      const isJsonColumn = column && (column.data_type.includes('json') || column.data_type.includes('jsonb'));
      if (!isJsonColumn) {
        const filterBtn = document.createElement('button');
        filterBtn.className = 'filter-btn';
        filterBtn.innerHTML = columnFilters[key] ? '🔽' : '🔽';
        filterBtn.title = 'Filter';
        filterBtn.style.cssText = 'background: none; border: none; cursor: pointer; padding: 2px 4px; font-size: 0.75rem; opacity: 0.6;';
        if (columnFilters[key]) {
          filterBtn.style.opacity = '1';
          filterBtn.style.color = 'var(--accent)';
        }
        filterBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          showColumnFilter(key, column, th, filterBtn);
        });
        nameContainer.appendChild(filterBtn);
      }
      
      // Add column type
      if (column && column.data_type) {
        const typeSpan = document.createElement('span');
        typeSpan.className = 'column-type';
        typeSpan.textContent = column.data_type;
        headerContent.appendChild(nameContainer);
        headerContent.appendChild(typeSpan);
      } else {
        headerContent.appendChild(nameContainer);
      }
      
      th.appendChild(headerContent);
      
      // Add click handler for sorting
      nameContainer.addEventListener('click', async () => {
        // Toggle sort direction if clicking the same column, otherwise default to ASC
        if (currentSortColumn === key) {
          currentSortDirection = currentSortDirection === 'ASC' ? 'DESC' : 'ASC';
        } else {
          currentSortColumn = key;
          currentSortDirection = 'DESC'; // Default to DESC for new column
        }
        // Reset to first page when sorting changes
        currentPage = 1;
        // Reload table data with new sort
        await loadTableData(schemaName, tableName, false);
      });
      
      // Show sort indicator on hover
      nameContainer.addEventListener('mouseenter', () => {
        if (currentSortColumn !== key) {
          sortIndicator.style.visibility = 'visible';
        }
      });
      nameContainer.addEventListener('mouseleave', () => {
        if (currentSortColumn !== key) {
          sortIndicator.style.visibility = 'hidden';
        }
      });
      
      headerRow.appendChild(th);
    });

    thead.appendChild(headerRow);

    // Create rows with inline editable cells
    console.log('Rendering rows:', result.rows.length, 'rows to render');
    console.log('Column names:', columnNames);
    result.rows.forEach((row, rowIndex) => {
      console.log(`Creating row ${rowIndex}, row keys:`, Object.keys(row));
      const tr = document.createElement('tr');
      tr.className = 'table-row';
      tr.dataset.rowIndex = rowIndex;

      // Add checkbox column at start
      const checkboxTd = document.createElement('td');
      checkboxTd.style.textAlign = 'center';
      checkboxTd.style.width = '40px';
      const rowCheckbox = document.createElement('input');
      rowCheckbox.type = 'checkbox';
      rowCheckbox.className = 'row-select-checkbox';
      rowCheckbox.addEventListener('change', (e) => {
        if (e.target.checked) {
          selectedRowIndices.add(rowIndex);
          tr.classList.add('selected-row');
        } else {
          selectedRowIndices.delete(rowIndex);
          tr.classList.remove('selected-row');
          // Uncheck select all if this row is unchecked
          selectAllItems = false;
          const selectAll = document.querySelector('.select-all-checkbox');
          if (selectAll) selectAll.checked = false;
        }
        updateDeleteSelectedButton();
      });
      checkboxTd.appendChild(rowCheckbox);
      tr.appendChild(checkboxTd);

      // Add actions column at start
      const actionsTd = document.createElement('td');
      actionsTd.className = 'actions-cell';
      actionsTd.style.width = '120px';
      const actionsDiv = document.createElement('div');
      actionsDiv.className = 'row-actions';
      actionsDiv.innerHTML = `
        <button class="row-action-btn edit-btn" onclick="editRowFull(${rowIndex})">Edit</button>
        <button class="row-action-btn delete-btn" onclick="deleteRowByIndex(${rowIndex})">Delete</button>
      `;
      actionsTd.appendChild(actionsDiv);
      tr.appendChild(actionsTd);

      // Add data columns
      columnNames.forEach((columnName, colIndex) => {
        try {
          const value = row[columnName];
          const column = tableColumns.find(col => col.column_name === columnName);
          const td = createEditableCell(value, column, row, columnName, rowIndex);
          tr.appendChild(td);
        } catch (e) {
          console.error(`Error creating cell for row ${rowIndex}, column ${columnName}:`, e);
          // Create a placeholder cell to prevent row from breaking
          const td = document.createElement('td');
          td.textContent = 'Error';
          td.style.color = 'red';
          tr.appendChild(td);
        }
      });

      tbody.appendChild(tr);
      console.log(`Row ${rowIndex} appended, tbody now has ${tbody.children.length} rows`);
    });

    console.log('Finished rendering. Total rows in tbody:', tbody.children.length);
    // Update delete button after rows are created
    updateDeleteSelectedButton();
  } catch (error) {
    console.error('Error loading table data:', error);
  }
}

function createEditableCell(value, column, rowData, columnName, rowIndex) {
  const td = document.createElement('td');
  td.className = 'editable-cell';
  td.dataset.columnName = columnName;
  td.dataset.rowIndex = rowIndex;

  // Check if this is a primary key column (non-editable)
  const isPrimaryKey = primaryKeyColumns.includes(columnName);
  if (isPrimaryKey) {
    td.classList.add('primary-key-cell');
  }

  // Display value
  updateCellDisplay(td, value, column);

  // Add double-click handler for editing
  if (!isPrimaryKey) {
    td.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      // For JSON/JSONB columns, open modal instead of inline editing
      if (column && (column.data_type.includes('json') || column.data_type.includes('jsonb'))) {
        // Get the current value from allTableRows to ensure we have the latest data
        // Use the value parameter as fallback, but prefer allTableRows for consistency
        let currentValue = value;
        if (allTableRows[rowIndex] && allTableRows[rowIndex].hasOwnProperty(columnName)) {
          currentValue = allTableRows[rowIndex][columnName];
        }
        console.log('Opening JSON editor for', columnName, 'with value:', currentValue, 'Type:', typeof currentValue);
        showJsonEditorModal(rowIndex, columnName, column, currentValue);
      } else {
        startCellEdit(td, column, rowData, rowIndex);
      }
    });
  }

  return td;
}

function updateCellDisplay(td, value, column) {
  // Reset styles
  td.style.color = '';
  td.style.fontStyle = '';
  
  // Reset to base classes
  const isPrimaryKey = primaryKeyColumns.includes(td.dataset.columnName);
  td.className = 'editable-cell' + (isPrimaryKey ? ' primary-key-cell' : '');

  if (value === null) {
    td.textContent = 'NULL';
    td.style.color = 'var(--text-secondary)';
    td.style.fontStyle = 'italic';
  } else if (typeof value === 'object') {
    td.textContent = JSON.stringify(value);
    td.className += ' data-type-json';
  } else if (typeof value === 'boolean') {
    td.textContent = value ? 'true' : 'false';
    td.className += ' data-type-boolean';
  } else {
    td.textContent = String(value);
  }
}

function startCellEdit(td, column, rowData, rowIndex) {
  // Store original value
  const originalValue = allTableRows[rowIndex][td.dataset.columnName];
  const columnName = td.dataset.columnName;

  // Track if we're already saving or cancelled to prevent double-save
  let isSaving = false;
  let isCancelled = false;

  // Store the document click handler so we can remove it
  let documentClickHandler = null;

  // Create appropriate input element
  let input;
  const currentValue = allTableRows[rowIndex][columnName];

  if (column && (column.data_type.includes('boolean') || column.data_type.includes('bool'))) {
    // Boolean - create select dropdown
    input = document.createElement('select');
    input.innerHTML = `
      <option value="true" ${currentValue === true || currentValue === 'true' ? 'selected' : ''}>true</option>
      <option value="false" ${currentValue === false || currentValue === 'false' ? 'selected' : ''}>false</option>
    `;
  } else if (column && (column.data_type.includes('json') || column.data_type.includes('jsonb'))) {
    // JSON/JSONB - should not reach here as modal is used instead
    // This is a fallback, but should not be called
    console.warn('JSON editing should use modal, not inline editing');
    return; // Exit early as JSON uses modal
  } else if (column && (column.data_type.includes('text') || column.data_type.includes('varchar') ||
             column.data_type.includes('char'))) {
    // Text - create textarea for long text or input for short
    if (column.character_maximum_length > 100 || column.data_type.includes('text')) {
      input = document.createElement('textarea');
      input.rows = column.data_type.includes('text') ? 4 : 2;
      input.style.minWidth = '300px';
      input.style.minHeight = '60px';
    } else {
      input = document.createElement('input');
      input.type = 'text';
    }
    input.value = currentValue === null ? '' : String(currentValue);
  } else if (column && (column.data_type.includes('int') || column.data_type.includes('numeric') ||
             column.data_type.includes('decimal') || column.data_type.includes('float') ||
             column.data_type.includes('double'))) {
    input = document.createElement('input');
    input.type = 'number';
    input.step = column.data_type.includes('int') ? '1' : 'any';
    input.value = currentValue === null ? '' : String(currentValue);
  } else if (column && (column.data_type.includes('date') || column.data_type.includes('time'))) {
    input = document.createElement('input');
    input.type = column.data_type.includes('time') && column.data_type.includes('date') ? 'datetime-local' :
                 column.data_type.includes('date') ? 'date' : 'time';
    // Format date value for input
    if (currentValue) {
      const dateValue = new Date(currentValue);
      if (!isNaN(dateValue.getTime())) {
        if (input.type === 'datetime-local') {
          input.value = dateValue.toISOString().slice(0, 16);
        } else if (input.type === 'date') {
          input.value = dateValue.toISOString().slice(0, 10);
        } else {
          input.value = dateValue.toTimeString().slice(0, 5);
        }
      }
    }
  } else {
    // Default to text input
    input = document.createElement('input');
    input.type = 'text';
    input.value = currentValue === null ? '' : String(currentValue);
  }

  input.className = 'inline-edit-input';
  input.style.width = '100%';
  input.style.padding = '0.5rem';
  input.style.background = 'var(--bg-tertiary)';
  input.style.border = '2px solid var(--accent)';
  input.style.borderRadius = '4px';
  input.style.color = 'var(--text-primary)';
  input.style.fontSize = 'inherit';
  input.style.fontFamily = 'inherit';

  // Save function for JSON editor (called by Save button) - define early so it's available in closures
  const saveJsonCellEdit = async (jsonValue, origValue, rIndex, colName, cellTd, col) => {
    // Prevent double-save
    if (isSaving || isCancelled) return;
    isSaving = true;

    // Remove document click listener
    if (documentClickHandler) {
      document.removeEventListener('mousedown', documentClickHandler);
      documentClickHandler = null;
    }

    // Clean up JSONEditor after getting value
    if (input._jsonEditor || (input._editorContainer && input._editorContainer._jsonEditor)) {
      const jsonEditor = input._jsonEditor || input._editorContainer._jsonEditor;
      try {
        jsonEditor.destroy();
      } catch (e) {
        // Editor might already be destroyed
      }
    }

    // Only save if value changed
    if (JSON.stringify(jsonValue) !== JSON.stringify(origValue)) {
      await saveCellValue(rIndex, colName, jsonValue, origValue);
    } else {
      // Just restore display
      updateCellDisplay(cellTd, origValue, col);
    }

    isSaving = false;
  };

  // Cancel handler - restore original value
  const cancelCellEdit = () => {
    isCancelled = true;
    // Remove document click listener
    if (documentClickHandler) {
      document.removeEventListener('mousedown', documentClickHandler);
      documentClickHandler = null;
    }
    // Clean up JSONEditor if it exists
    if (input._jsonEditor || (input._editorContainer && input._editorContainer._jsonEditor)) {
      const jsonEditor = input._jsonEditor || input._editorContainer._jsonEditor;
      try {
        jsonEditor.destroy();
      } catch (e) {
        // Editor might already be destroyed
      }
    }
    updateCellDisplay(td, originalValue, column);
  };

  // Replace cell content with input
  td.innerHTML = '';
  td.appendChild(input);
  
  // Initialize JSONEditor after adding to DOM
  if (input.className === 'json-editor-wrapper' && input._editorContainer) {
    if (typeof JSONEditor !== 'undefined') {
      try {
        // Parse current value - handle it properly whether it's already parsed or a string
        let jsonValue;
        const currentValue = input._currentValue;
        
        // Handle null or empty
        if (currentValue === null || currentValue === '') {
          jsonValue = {};
        } else if (typeof currentValue === 'object' && currentValue !== null) {
          // Already a parsed object
          jsonValue = currentValue;
        } else if (typeof currentValue === 'string') {
          // Try to parse string
          try {
            jsonValue = JSON.parse(currentValue);
          } catch (e) {
            // If parsing fails, try to use it as-is (might be invalid JSON we want to show)
            console.warn('Failed to parse JSON value:', e);
            jsonValue = {};
          }
        } else {
          // Fallback
          jsonValue = {};
        }

        // Create JSON editor (now that container is in DOM)
        const jsonEditor = new JSONEditor(input._editorContainer, {
          mode: 'code',
          modes: ['code', 'tree', 'text'],
          search: false,
          mainMenuBar: false,
          statusBar: true, // Enable status bar to show errors
          theme: 'ace/theme/tomorrow_night',
          onError: function(error) {
            // Error is already shown in the editor
            console.log('JSON Editor Error:', error);
          }
        });

        // Set initial value - use setTimeout to ensure editor is fully initialized
        setTimeout(() => {
          try {
            // Make sure we have a valid value
            if (jsonValue === null || jsonValue === undefined) {
              jsonValue = {};
            }
            jsonEditor.set(jsonValue);
            console.log('JSON Editor initialized with value:', jsonValue);
          } catch (e) {
            console.error('Error setting JSON editor value:', e, 'Value was:', jsonValue);
            // Try with empty object as fallback
            try {
              jsonEditor.set({});
            } catch (e2) {
              console.error('Error setting fallback value:', e2);
            }
          }
        }, 100);

        // Store editor reference
        input._editorContainer._jsonEditor = jsonEditor;
        input._jsonEditor = jsonEditor; // Also store on wrapper for easy access
        
        // Save button handler
        input._saveBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          try {
            // Validate and get JSON value
            const jsonValue = jsonEditor.get();
            // If get() succeeds, JSON is valid
            saveJsonCellEdit(jsonValue, input._originalValue, input._rowIndex, input._columnName, input._td, input._column);
          } catch (err) {
            // Invalid JSON - error is already highlighted in editor
            // Show alert with details
            alert('Invalid JSON: ' + err.message + '\n\nPlease fix the syntax errors before saving.');
          }
        });
        
        // Cancel button handler
        input._cancelBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          cancelCellEdit();
        });
        
        // Focus the editor
        setTimeout(() => {
          if (jsonEditor && jsonEditor.aceEditor) {
            jsonEditor.aceEditor.focus();
          }
        }, 150);
      } catch (e) {
        console.error('Error initializing JSON editor:', e);
        // Fallback to textarea
        const textarea = document.createElement('textarea');
        textarea.value = input._currentValue === null ? '' : (typeof input._currentValue === 'object' ? JSON.stringify(input._currentValue, null, 2) : String(input._currentValue));
        textarea.rows = 6;
        textarea.style.minWidth = '300px';
        td.innerHTML = '';
        td.appendChild(textarea);
        input = textarea;
      }
    } else {
      // JSONEditor not loaded, fallback to textarea
      console.warn('JSONEditor not loaded, using textarea fallback');
      const textarea = document.createElement('textarea');
      textarea.value = input._currentValue === null ? '' : (typeof input._currentValue === 'object' ? JSON.stringify(input._currentValue, null, 2) : String(input._currentValue));
      textarea.rows = 6;
      textarea.style.minWidth = '300px';
      td.innerHTML = '';
      td.appendChild(textarea);
      input = textarea;
    }
  } else if (input.tagName === 'INPUT' || input.tagName === 'TEXTAREA') {
    input.focus();
    input.select();
  } else if (input.tagName !== 'SELECT') {
    input.focus();
  }

  // Handle save function
  const saveCellEdit = async () => {
    // Skip auto-save for JSON editors (they use Save button)
    if (column && (column.data_type.includes('json') || column.data_type.includes('jsonb'))) {
      return;
    }

    // Prevent double-save or save after cancel
    if (isSaving || isCancelled) return;
    isSaving = true;

    // Remove document click listener
    if (documentClickHandler) {
      document.removeEventListener('mousedown', documentClickHandler);
      documentClickHandler = null;
    }

    let newValue = input.value;
    
    // Convert value based on type
    if (column && (column.data_type.includes('boolean') || column.data_type.includes('bool'))) {
      newValue = newValue === 'true';
    } else if (column && (column.data_type.includes('int') || column.data_type.includes('numeric') ||
               column.data_type.includes('decimal') || column.data_type.includes('float') ||
               column.data_type.includes('double'))) {
      newValue = newValue === '' ? null : Number(newValue);
    } else if (newValue === '') {
      newValue = null;
    }

    // Only save if value changed
    if (newValue !== originalValue) {
      await saveCellValue(rowIndex, columnName, newValue, originalValue);
    } else {
      // Just restore display
      updateCellDisplay(td, originalValue, column);
    }

    isSaving = false;
  };

  // Blur handler - save when clicking outside
  const saveCellEditBlur = () => {
    // Skip blur for JSONEditor (it uses Save/Cancel buttons)
    if (input.className === 'json-editor-wrapper' || 
        (input._editorContainer && input._editorContainer._jsonEditor) ||
        input._jsonEditor) {
      return;
    }
    
    // Use a small timeout to allow click events on buttons to process first
    // This prevents conflicts when clicking on row action buttons
    setTimeout(() => {
      // Check if input still exists (hasn't been replaced by display) and we haven't cancelled
      if (td.contains(input) && !isCancelled && !isSaving) {
        saveCellEdit();
      }
    }, 10);
  };

  // Save on blur (click outside)
  input.addEventListener('blur', saveCellEditBlur);

  // Also handle document clicks as a backup (for cases where blur might not fire)
  documentClickHandler = (e) => {
    // Skip document click handler for JSONEditor (it uses Save/Cancel buttons)
    if (input.className === 'json-editor-wrapper' || 
        (input._editorContainer && input._editorContainer._jsonEditor) ||
        input._jsonEditor) {
      return;
    }
    
    // If click is outside the input, save
    if (!td.contains(e.target) && td.contains(input) && !isCancelled && !isSaving) {
      saveCellEdit();
    }
  };
  
  // Add click listener on next tick to avoid immediate triggering
  setTimeout(() => {
    document.addEventListener('mousedown', documentClickHandler);
  }, 0);

  // Save on Enter/Return key
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === 'Return') {
      // For textareas, only save on Ctrl+Enter or Cmd+Enter
      if (input.tagName === 'TEXTAREA') {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          isCancelled = false; // Reset cancel flag in case it was set
          saveCellEdit();
        }
      } else {
        // For other inputs, save on Enter
        e.preventDefault();
        isCancelled = false; // Reset cancel flag in case it was set
        saveCellEdit();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelCellEdit();
    }
  });
}

async function saveCellValue(rowIndex, columnName, newValue, oldValue) {
  if (!currentTable) return;

  try {
    const rowData = allTableRows[rowIndex];
    const primaryKey = {};
    primaryKeyColumns.forEach(col => {
      primaryKey[col] = rowData[col];
    });

    // Prepare update data (only the changed column)
    const updateData = { [columnName]: newValue };

    const result = await window.electronAPI.dbUpdateRow(
      currentTable.schema,
      currentTable.name,
      primaryKey,
      updateData
    );

    if (result.success) {
      // Update local data
      allTableRows[rowIndex][columnName] = newValue;

      // Update the cell display
      const tbody = document.getElementById('dataTableBody');
      const tr = tbody.querySelector(`tr[data-row-index="${rowIndex}"]`);
      if (tr) {
        const td = tr.querySelector(`td[data-column-name="${columnName}"]`);
        if (td) {
          const column = tableColumns.find(col => col.column_name === columnName);
          updateCellDisplay(td, newValue, column);
        }
      }

      // Add to undo history only after successful save, and clear redo history
      redoHistory = [];
      addToUndoHistory({
        type: 'cell-edit',
        rowIndex: rowIndex,
        columnName: columnName,
        oldValue: oldValue,
        newValue: newValue,
        primaryKey: primaryKey
      });
    } else {
      // Restore old value on error
      const tbody = document.getElementById('dataTableBody');
      const tr = tbody.querySelector(`tr[data-row-index="${rowIndex}"]`);
      if (tr) {
        const td = tr.querySelector(`td[data-column-name="${columnName}"]`);
        if (td) {
          const column = tableColumns.find(col => col.column_name === columnName);
          updateCellDisplay(td, oldValue, column);
        }
      }
      alert('Update failed: ' + (result.error || 'Unknown error'));
    }
  } catch (error) {
    console.error('Error saving cell:', error);
    // Restore old value on error
    const tbody = document.getElementById('dataTableBody');
    const tr = tbody.querySelector(`tr[data-row-index="${rowIndex}"]`);
    if (tr) {
      const td = tr.querySelector(`td[data-column-name="${columnName}"]`);
      if (td) {
        const column = tableColumns.find(col => col.column_name === columnName);
        updateCellDisplay(td, oldValue, column);
      }
    }
    alert('Update failed: ' + error.message);
  }
}

// Undo/Redo Functions
function addToUndoHistory(action) {
  undoHistory.push({
    ...action,
    timestamp: Date.now()
  });

  // Limit history size
  if (undoHistory.length > MAX_HISTORY_SIZE) {
    undoHistory.shift();
  }

  updateUndoRedoButtons();
}

async function performUndo() {
  if (undoHistory.length === 0) return;

  const action = undoHistory.pop();
  redoHistory.push(action);

  try {
    if (action.type === 'cell-edit') {
      // Revert cell value
      const rowData = allTableRows[action.rowIndex];
      const primaryKey = action.primaryKey;
      const updateData = { [action.columnName]: action.oldValue };

      const result = await window.electronAPI.dbUpdateRow(
        currentTable.schema,
        currentTable.name,
        primaryKey,
        updateData
      );

      if (result.success) {
        // Update local data
        allTableRows[action.rowIndex][action.columnName] = action.oldValue;

        // Update display
        const tbody = document.getElementById('dataTableBody');
        const tr = tbody.querySelector(`tr[data-row-index="${action.rowIndex}"]`);
        if (tr) {
          const td = tr.querySelector(`td[data-column-name="${action.columnName}"]`);
          if (td) {
            const column = tableColumns.find(col => col.column_name === action.columnName);
            updateCellDisplay(td, action.oldValue, column);
          }
        }
      }
    }
    // Add other action types as needed (delete, insert, etc.)

    updateUndoRedoButtons();
  } catch (error) {
    console.error('Undo failed:', error);
    alert('Undo failed: ' + error.message);
  }
}

async function performRedo() {
  if (redoHistory.length === 0) return;

  const action = redoHistory.pop();
  undoHistory.push(action);

  try {
    if (action.type === 'cell-edit') {
      // Re-apply cell value
      const primaryKey = action.primaryKey;
      const updateData = { [action.columnName]: action.newValue };

      const result = await window.electronAPI.dbUpdateRow(
        currentTable.schema,
        currentTable.name,
        primaryKey,
        updateData
      );

      if (result.success) {
        // Update local data
        allTableRows[action.rowIndex][action.columnName] = action.newValue;

        // Update display
        const tbody = document.getElementById('dataTableBody');
        const tr = tbody.querySelector(`tr[data-row-index="${action.rowIndex}"]`);
        if (tr) {
          const td = tr.querySelector(`td[data-column-name="${action.columnName}"]`);
          if (td) {
            const column = tableColumns.find(col => col.column_name === action.columnName);
            updateCellDisplay(td, action.newValue, column);
          }
        }
      }
    }
    // Add other action types as needed

    updateUndoRedoButtons();
  } catch (error) {
    console.error('Redo failed:', error);
    alert('Redo failed: ' + error.message);
  }
}

function updateUndoRedoButtons() {
  const undoBtn = document.getElementById('undoBtn');
  const redoBtn = document.getElementById('redoBtn');
  
  if (undoBtn) {
    undoBtn.disabled = undoHistory.length === 0;
    undoBtn.title = undoHistory.length > 0 ? `Undo (${undoHistory.length} available)` : 'Undo';
  }
  
  if (redoBtn) {
    redoBtn.disabled = redoHistory.length === 0;
    redoBtn.title = redoHistory.length > 0 ? `Redo (${redoHistory.length} available)` : 'Redo';
  }
}

// Global functions for onclick handlers
function editRowFull(rowIndex) {
  const rowData = allTableRows[rowIndex];
  showEditRowModal(rowData);
}

function deleteRowByIndex(rowIndex) {
  const rowData = allTableRows[rowIndex];
  showDeleteConfirmation(rowData);
}

function updateDeleteSelectedButton() {
  const deleteBtn = document.getElementById('deleteSelectedBtn');
  if (deleteBtn) {
    if (selectAllItems) {
      deleteBtn.style.display = 'inline-block';
      deleteBtn.textContent = `Delete All (${totalRecords.toLocaleString()} items)`;
    } else if (selectedRowIndices.size > 0) {
      deleteBtn.style.display = 'inline-block';
      deleteBtn.textContent = `Delete Selected (${selectedRowIndices.size})`;
    } else {
      deleteBtn.style.display = 'none';
    }
  }
}

function updatePaginationControls(totalPages) {
  const paginationControls = document.getElementById('paginationControls');
  const firstBtn = document.getElementById('firstPageBtn');
  const prevBtn = document.getElementById('prevPageBtn');
  const nextBtn = document.getElementById('nextPageBtn');
  const lastBtn = document.getElementById('lastPageBtn');
  const pageInfo = document.getElementById('pageInfo');

  if (totalPages <= 1) {
    paginationControls.style.display = 'none';
    return;
  }

  paginationControls.style.display = 'flex';
  pageInfo.textContent = `Page ${currentPage} of ${totalPages}`;

  // Enable/disable buttons based on current page
  firstBtn.disabled = currentPage === 1;
  prevBtn.disabled = currentPage === 1;
  nextBtn.disabled = currentPage === totalPages;
  lastBtn.disabled = currentPage === totalPages;
}

async function deleteSelectedRows() {
  if (selectAllItems) {
    // Delete all items
    const confirmMessage = `Are you sure you want to delete ALL ${totalRecords.toLocaleString()} rows? This action cannot be undone.`;
    if (!confirm(confirmMessage)) {
      return;
    }

    try {
      // Fetch all rows and delete them
      let offset = 0;
      const limit = 1000; // Process in batches
      let totalDeleted = 0;

      while (true) {
        const result = await window.electronAPI.dbGetTableData(
          currentTable.schema,
          currentTable.name,
          limit,
          offset,
          currentSortColumn,
          currentSortDirection
        );

        if (result.rows.length === 0) break;

        // Delete rows in reverse order to avoid index shifting issues
        const rowsToDelete = result.rows.slice().reverse();
        
        for (const rowData of rowsToDelete) {
          const primaryKey = {};
          primaryKeyColumns.forEach(col => {
            primaryKey[col] = rowData[col];
          });

          const deleteResult = await window.electronAPI.dbDeleteRow(
            currentTable.schema,
            currentTable.name,
            primaryKey
          );

          if (!deleteResult.success) {
            console.error(`Failed to delete row:`, deleteResult.error);
            alert(`Failed to delete one or more rows: ${deleteResult.error}`);
            throw new Error('Delete failed');
          }
          totalDeleted++;
        }

        offset += limit;
        if (result.rows.length < limit) break; // No more rows
      }

      // Clear selection and refresh data
      selectAllItems = false;
      selectedRowIndices.clear();
      updateDeleteSelectedButton();
      await loadTableData(currentTable.schema, currentTable.name, true); // Reset to page 1
    } catch (error) {
      console.error('Error deleting all rows:', error);
      alert('Error deleting rows: ' + error.message);
    }
  } else if (selectedRowIndices.size > 0) {
    // Delete selected items on current page
    const count = selectedRowIndices.size;
    const confirmMessage = `Are you sure you want to delete ${count} row${count > 1 ? 's' : ''}? This action cannot be undone.`;
    
    if (!confirm(confirmMessage)) {
      return;
    }

    try {
      const indicesToDelete = Array.from(selectedRowIndices).sort((a, b) => b - a); // Sort descending to delete from end first
      
      for (const rowIndex of indicesToDelete) {
        const rowData = allTableRows[rowIndex];
        if (!rowData || !currentTable) continue;

        const primaryKey = {};
        primaryKeyColumns.forEach(col => {
          primaryKey[col] = rowData[col];
        });

        const result = await window.electronAPI.dbDeleteRow(
          currentTable.schema,
          currentTable.name,
          primaryKey
        );

        if (!result.success) {
          console.error(`Failed to delete row ${rowIndex}:`, result.error);
          alert(`Failed to delete one or more rows: ${result.error}`);
          break; // Stop on first error
        }
      }

      // Clear selection and refresh data
      selectedRowIndices.clear();
      updateDeleteSelectedButton();
      await loadTableData(currentTable.schema, currentTable.name, false);
    } catch (error) {
      console.error('Error deleting selected rows:', error);
      alert('Error deleting rows: ' + error.message);
    }
  }
}

// Legacy functions for backwards compatibility
function editRow(rowData) {
  showEditRowModal(rowData);
}

function deleteRow(rowData) {
  showDeleteConfirmation(rowData);
}

// Modal event listeners
document.getElementById('editRowForm').addEventListener('submit', handleEditRowSubmit);
document.getElementById('cancelEditBtn').addEventListener('click', hideEditRowModal);
document.getElementById('confirmDeleteBtn').addEventListener('click', confirmDelete);
document.getElementById('cancelDeleteBtn').addEventListener('click', hideDeleteConfirmation);

// JSON Editor Modal event listeners
document.getElementById('saveJsonBtn').addEventListener('click', saveJsonEditorModal);
document.getElementById('cancelJsonBtn').addEventListener('click', hideJsonEditorModal);

// Utility Functions
function clearAllData() {
  document.getElementById('schemasList').innerHTML = '';
  document.getElementById('tablesList').innerHTML = '';
  document.getElementById('rolesTableBody').innerHTML = '';
  document.getElementById('indexesViewTableBody').innerHTML = '';
  if (relationshipsNetwork) {
    relationshipsNetwork.destroy();
    relationshipsNetwork = null;
  }
}

