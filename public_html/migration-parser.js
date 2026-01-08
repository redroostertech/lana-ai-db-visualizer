/**
 * SQL Migration Parser
 * Extracts schema changes from SQL migration files
 */

class MigrationParser {
  /**
   * Parse SQL migration file to extract schema changes
   */
  static parseMigration(sql) {
    const changes = {
      tables: {
        create: [],
        alter: [],
        drop: []
      },
      indexes: {
        create: [],
        drop: []
      },
      functions: {
        create: [],
        drop: []
      },
      triggers: {
        create: [],
        drop: []
      },
      comments: []
    };

    // Normalize SQL - remove comments and normalize whitespace
    const normalized = sql
      .replace(/--.*$/gm, '') // Remove single-line comments
      .replace(/\/\*[\s\S]*?\*\//g, '') // Remove multi-line comments
      .replace(/\s+/g, ' ')
      .trim();

    // Extract CREATE TABLE statements
    const createTableRegex = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:(\w+)\.)?(\w+)/gi;
    let match;
    while ((match = createTableRegex.exec(normalized)) !== null) {
      const schema = match[1] || 'public';
      const tableName = match[2];
      changes.tables.create.push({
        schema,
        name: tableName,
        fullName: schema === 'public' ? tableName : `${schema}.${tableName}`
      });
    }

    // Extract ALTER TABLE statements
    const alterTableRegex = /ALTER\s+TABLE\s+(?:(\w+)\.)?(\w+)\s+(ADD|DROP|ALTER|RENAME)/gi;
    while ((match = alterTableRegex.exec(normalized)) !== null) {
      const schema = match[1] || 'public';
      const tableName = match[2];
      const operation = match[3];
      changes.tables.alter.push({
        schema,
        name: tableName,
        operation,
        fullName: schema === 'public' ? tableName : `${schema}.${tableName}`
      });
    }

    // Extract DROP TABLE statements
    const dropTableRegex = /DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:(\w+)\.)?(\w+)/gi;
    while ((match = dropTableRegex.exec(normalized)) !== null) {
      const schema = match[1] || 'public';
      const tableName = match[2];
      changes.tables.drop.push({
        schema,
        name: tableName,
        fullName: schema === 'public' ? tableName : `${schema}.${tableName}`
      });
    }

    // Extract CREATE INDEX statements
    const createIndexRegex = /CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)\s+ON\s+(?:(\w+)\.)?(\w+)/gi;
    while ((match = createIndexRegex.exec(normalized)) !== null) {
      const indexName = match[1];
      const schema = match[2] || 'public';
      const tableName = match[3];
      changes.indexes.create.push({
        name: indexName,
        schema,
        table: tableName,
        fullName: `${schema}.${tableName}.${indexName}`
      });
    }

    // Extract DROP INDEX statements
    const dropIndexRegex = /DROP\s+INDEX\s+(?:IF\s+EXISTS\s+)?(?:(\w+)\.)?(\w+)/gi;
    while ((match = dropIndexRegex.exec(normalized)) !== null) {
      const schema = match[1] || 'public';
      const indexName = match[2];
      changes.indexes.drop.push({
        schema,
        name: indexName
      });
    }

    // Extract CREATE FUNCTION statements
    const createFunctionRegex = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(\w+)/gi;
    while ((match = createFunctionRegex.exec(normalized)) !== null) {
      changes.functions.create.push({
        name: match[1]
      });
    }

    // Extract CREATE TRIGGER statements
    const createTriggerRegex = /CREATE\s+TRIGGER\s+(\w+)\s+ON\s+(?:(\w+)\.)?(\w+)/gi;
    while ((match = createTriggerRegex.exec(normalized)) !== null) {
      const triggerName = match[1];
      const schema = match[2] || 'public';
      const tableName = match[3];
      changes.triggers.create.push({
        name: triggerName,
        schema,
        table: tableName
      });
    }

    // Extract DROP TRIGGER statements
    const dropTriggerRegex = /DROP\s+TRIGGER\s+(?:IF\s+EXISTS\s+)?(\w+)\s+ON\s+(?:(\w+)\.)?(\w+)/gi;
    while ((match = dropTriggerRegex.exec(normalized)) !== null) {
      const triggerName = match[1];
      const schema = match[2] || 'public';
      const tableName = match[3];
      changes.triggers.drop.push({
        name: triggerName,
        schema,
        table: tableName
      });
    }

    // Extract migration metadata from comments
    const commentLines = sql.split('\n').filter(line => line.trim().startsWith('--'));
    commentLines.forEach(line => {
      const match = line.match(/--\s*(\w+):\s*(.+)/i);
      if (match) {
        changes.comments.push({
          key: match[1].toLowerCase(),
          value: match[2].trim()
        });
      }
    });

    return changes;
  }

  /**
   * Compare migration changes with current database state
   */
  static async compareWithDatabase(changes, dbAPI) {
    const comparison = {
      tables: {
        new: [],
        modified: [],
        removed: [],
        unchanged: []
      },
      indexes: {
        new: [],
        removed: [],
        unchanged: []
      }
    };

    // Check tables
    for (const table of changes.tables.create) {
      try {
        const existingTables = await dbAPI.dbGetTables(table.schema);
        const exists = existingTables.some(t => t.table_name === table.name);
        if (exists) {
          comparison.tables.modified.push(table);
        } else {
          comparison.tables.new.push(table);
        }
      } catch (error) {
        // Table doesn't exist or schema doesn't exist
        comparison.tables.new.push(table);
      }
    }

    for (const table of changes.tables.drop) {
      try {
        const existingTables = await dbAPI.dbGetTables(table.schema);
        const exists = existingTables.some(t => t.table_name === table.name);
        if (exists) {
          comparison.tables.removed.push(table);
        }
      } catch (error) {
        // Table already doesn't exist
      }
    }

    // Check indexes
    for (const index of changes.indexes.create) {
      try {
        const existingIndexes = await dbAPI.dbGetIndexes(index.schema);
        const exists = existingIndexes.some(idx => idx.indexname === index.name && idx.tablename === index.table);
        if (exists) {
          comparison.indexes.unchanged.push(index);
        } else {
          comparison.indexes.new.push(index);
        }
      } catch (error) {
        comparison.indexes.new.push(index);
      }
    }

    for (const index of changes.indexes.drop) {
      try {
        const existingIndexes = await dbAPI.dbGetIndexes(index.schema);
        const exists = existingIndexes.some(idx => idx.indexname === index.name);
        if (exists) {
          comparison.indexes.removed.push(index);
        }
      } catch (error) {
        // Index already doesn't exist
      }
    }

    return comparison;
  }
}

