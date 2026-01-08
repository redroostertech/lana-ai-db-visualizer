# Lana AI Database Visualizer

An Electron-based desktop application for visualizing PostgreSQL database schemas, tables, relationships, roles, and indexes.

## Features

- **Schema Browser**: View all database schemas
- **Table Explorer**: Browse tables with detailed column information
- **Relationship Graph**: Interactive visualization of foreign key relationships between tables
- **Role Management**: View all database roles and their permissions
- **Index Viewer**: Explore all indexes across schemas
- **Data Preview**: Preview table data with pagination
- **Secure Connection**: Store connection settings securely (password not saved)

## Installation

1. Install dependencies:
```bash
npm install
```

## Usage

### Development Mode

```bash
npm run dev
```

### Production Mode

```bash
npm start
```

## Building

### macOS
```bash
npm run build:mac
```

### Windows
```bash
npm run build:win
```

### Linux
```bash
npm run build:linux
```

## Connection

On first launch, you'll be prompted to enter your PostgreSQL connection details:

- **Host**: Database host (default: 127.0.0.1)
- **Port**: Database port (default: 5432)
- **Database**: Database name (default: lana_chef)
- **User**: PostgreSQL username (default: postgres)
- **Password**: PostgreSQL password
- **SSL**: Enable if using SSL connection

Connection settings (except password) are saved for convenience. You'll need to re-enter the password each time you connect.

## Features Overview

### Schemas View
Browse all available database schemas. Click on a schema to view its tables.

### Tables View
View all tables in the selected schema. Click on a table to see:
- **Columns**: Column names, types, nullability, and defaults
- **Data**: Preview of table data (first 100 rows)
- **Indexes**: All indexes defined on the table

### Relationships View
Interactive graph showing foreign key relationships between tables. You can:
- Drag nodes to rearrange
- Zoom in/out
- Click on edges to see relationship details

### Roles View
View all database roles with their permissions:
- Superuser status
- Create role permission
- Create database permission
- Login capability
- Replication permission

### Indexes View
Browse all indexes in the selected schema, organized by table.

## Technology Stack

- **Electron**: Desktop application framework
- **PostgreSQL (pg)**: Database driver
- **vis-network**: Graph visualization library
- **electron-store**: Secure local storage

## Security

- Passwords are never stored
- Connection settings are stored locally using electron-store
- All database queries use parameterized statements to prevent SQL injection

## License

Proprietary - All rights reserved.





