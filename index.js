const http = require('http');
const fs = require('fs');
const path = require('path');
const querystring = require('querystring');
const mysql = require('mysql2');

const port = 8000;
const rootDir = __dirname;

const dbConfig = {
  host: 'localhost',
  user: 'p2p_user',
  password: 'mypassword',
  database: 'p2p_app'
};

const connection = mysql.createConnection({
  host: dbConfig.host,
  user: dbConfig.user,
  password: dbConfig.password
});

function logError(prefix, err) {
  console.error(`${prefix}:`, err && err.message ? err.message : err);
}

function createDatabaseAndTable() {
  connection.query(`CREATE DATABASE IF NOT EXISTS ${dbConfig.database}`, (err) => {
    if (err) {
      logError('Failed to create database', err);
      return;
    }

    connection.changeUser({ database: dbConfig.database }, (changeErr) => {
      if (changeErr) {
        logError('Failed to switch database', changeErr);
        return;
      }

      const createUsersTable = `
        CREATE TABLE IF NOT EXISTS users (
          id INT AUTO_INCREMENT PRIMARY KEY,
          name VARCHAR(100),
          email VARCHAR(100) UNIQUE NOT NULL,
          password VARCHAR(255) NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
      `;

      const createMessagesTable = `
        CREATE TABLE IF NOT EXISTS messages (
          id INT AUTO_INCREMENT PRIMARY KEY,
          sender_id INT NOT NULL,
          receiver_id INT NOT NULL,
          message TEXT NOT NULL,
          sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (receiver_id) REFERENCES users(id) ON DELETE CASCADE
        )
      `;

      const createContactsTable = `
        CREATE TABLE IF NOT EXISTS contacts (
          id INT AUTO_INCREMENT PRIMARY KEY,
          user_id INT NOT NULL,
          contact_id INT NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY user_contact_unique (user_id, contact_id),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (contact_id) REFERENCES users(id) ON DELETE CASCADE
        )
      `;

      connection.query(createUsersTable, (tableErr) => {
        if (tableErr) {
          logError('Failed to create users table', tableErr);
          return;
        }

        connection.query(createMessagesTable, (messagesErr) => {
          if (messagesErr) {
            logError('Failed to create messages table', messagesErr);
            return;
          }

          connection.query(createContactsTable, (contactsErr) => {
            if (contactsErr) {
              logError('Failed to create contacts table', contactsErr);
              return;
            }

            console.log('MySQL database, users table, messages table, and contacts table are ready');
          });
        });
      });
    });
  });
}

function serveFile(res, filePath) {
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal Server Error');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const mimeTypes = {
      '.html': 'text/html; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.gif': 'image/gif',
      '.svg': 'image/svg+xml',
      '.ico': 'image/x-icon'
    };
    const contentType = mimeTypes[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(content);
  });
}

function parseBody(req, callback) {
  let body = '';
  req.on('data', (chunk) => {
    body += chunk.toString();
  });
  req.on('end', () => {
    callback(querystring.parse(body));
  });
}

function respondHtml(res, html) {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

connection.connect((err) => {
  if (err) {
    logError('MySQL connection failed', err);
    return;
  }

  console.log('Connected to MySQL');
  createDatabaseAndTable();
});

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  if (req.method === 'POST' && pathname === '/register') {
    parseBody(req, (body) => {
      const { name = '', email = '', password = '' } = body;

      if (!email || !password) {
        respondHtml(res, '<h1>Register failed: email and password required</h1>');
        return;
      }

      const insertSql = 'INSERT INTO users (name, email, password) VALUES (?, ?, ?)';
      connection.query(insertSql, [name, email, password], (insertErr) => {
        if (insertErr) {
          if (insertErr.code === 'ER_DUP_ENTRY') {
            respondHtml(res, '<h1>User already exists</h1><p><a href="/register.html">Try again</a></p>');
            return;
          }

          logError('Register query failed', insertErr);
          respondHtml(res, '<h1>Registration error</h1>');
          return;
        }

        respondHtml(res, '<h1>Registration successful</h1><p><a href="/login.html">Login</a></p>');
      });
    });
    return;
  }

  if (req.method === 'POST' && pathname === '/login') {
    parseBody(req, (body) => {
      const { email = '', password = '' } = body;

      if (!email || !password) {
        respondHtml(res, '<h1>Login failed: email and password required</h1>');
        return;
      }

      const selectSql = 'SELECT * FROM users WHERE email = ? AND password = ?';
      connection.query(selectSql, [email, password], (selectErr, results) => {
        if (selectErr) {
          logError('Login query failed', selectErr);
          respondHtml(res, '<h1>Login error</h1>');
          return;
        }

        if (results.length === 0) {
          respondHtml(res, '<h1>Invalid login</h1><p><a href="/login.html">Try again</a></p>');
          return;
        }

        const userId = results[0].id;
        res.writeHead(302, { Location: `/homepage.html?user_id=${userId}` });
        res.end();
      });
    });
    return;
  }

  if (req.method === 'POST' && pathname === '/add-contact') {
    parseBody(req, (body) => {
      const { user_id = '', contact_id = '' } = body;

      if (!user_id || !contact_id) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'user_id and contact_id are required' }));
        return;
      }

      if (user_id === contact_id) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Cannot add yourself as a contact' }));
        return;
      }

      connection.query('SELECT id FROM users WHERE id = ?', [contact_id], (userErr, userResults) => {
        if (userErr) {
          logError('Add contact lookup failed', userErr);
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: 'Unable to verify contact' }));
          return;
        }

        if (userResults.length === 0) {
          res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: 'Contact user not found' }));
          return;
        }

        connection.query(
          'INSERT IGNORE INTO contacts (user_id, contact_id) VALUES (?, ?)',
          [user_id, contact_id],
          (insertErr) => {
            if (insertErr) {
              logError('Add contact failed', insertErr);
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
              res.end(JSON.stringify({ error: 'Unable to add contact' }));
              return;
            }

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: true }));
          }
        );
      });
    });
    return;
  }

  if (req.method === 'POST' && pathname === '/delete-contact') {
    parseBody(req, (body) => {
      const { user_id = '', contact_id = '' } = body;

      if (!user_id || !contact_id) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'user_id and contact_id are required' }));
        return;
      }

      connection.query('DELETE FROM contacts WHERE user_id = ? AND contact_id = ?', [user_id, contact_id], (delErr) => {
        if (delErr) {
          logError('Delete contact failed', delErr);
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: 'Unable to delete contact' }));
          return;
        }

        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: true }));
      });
    });
    return;
  }

  if (req.method === 'GET' && pathname === '/user-data') {
    const userId = url.searchParams.get('user_id');

    if (!userId) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'user_id is required' }));
      return;
    }

    connection.query('SELECT id, name, email FROM users WHERE id = ?', [userId], (userErr, userResults) => {
      if (userErr) {
        logError('Load user failed', userErr);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Unable to load user' }));
        return;
      }

      if (userResults.length === 0) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'User not found' }));
        return;
      }

      const contactsSql = `
        SELECT DISTINCT u.id, u.name, u.email
        FROM users u
        LEFT JOIN contacts c ON u.id = c.contact_id AND c.user_id = ?
        LEFT JOIN messages m ON (
          (m.sender_id = ? AND m.receiver_id = u.id)
          OR (m.receiver_id = ? AND m.sender_id = u.id)
        )
        WHERE u.id != ?
          AND (c.contact_id IS NOT NULL OR m.id IS NOT NULL)
        ORDER BY u.name
      `;

      connection.query(contactsSql, [userId, userId, userId, userId], (contactsErr, contacts) => {
        if (contactsErr) {
          logError('Load contacts failed', contactsErr);
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: 'Unable to load contacts' }));
          return;
        }

        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ user: userResults[0], contacts }));
      });
    });
    return;
  }

  if (req.method === 'GET' && pathname === '/messages') {
    const senderId = url.searchParams.get('sender_id');
    const receiverId = url.searchParams.get('receiver_id');

    if (!senderId || !receiverId) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'sender_id and receiver_id are required' }));
      return;
    }

    const selectSql = `
      SELECT m.id, m.sender_id, m.receiver_id, m.message, m.sent_at,
             s.name AS sender_name
      FROM messages m
      LEFT JOIN users s ON m.sender_id = s.id
      WHERE (m.sender_id = ? AND m.receiver_id = ?) OR (m.sender_id = ? AND m.receiver_id = ?)
      ORDER BY m.sent_at ASC
    `;

    connection.query(selectSql, [senderId, receiverId, receiverId, senderId], (selectErr, results) => {
      if (selectErr) {
        logError('Load messages failed', selectErr);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Unable to load messages' }));
        return;
      }

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ messages: results }));
    });
    return;
  }

  if (req.method === 'POST' && pathname === '/send-message') {
    parseBody(req, (body) => {
      const { sender_id = '', receiver_id = '', message = '' } = body;

      if (!sender_id || !receiver_id || !message) {
        respondHtml(res, '<h1>Message failed: sender, receiver, and message are required</h1>');
        return;
      }

      const insertSql = 'INSERT INTO messages (sender_id, receiver_id, message) VALUES (?, ?, ?)';
      connection.query(insertSql, [sender_id, receiver_id, message], (insertErr) => {
        if (insertErr) {
          logError('Send message failed', insertErr);
          respondHtml(res, '<h1>Unable to save message</h1>');
          return;
        }

        res.writeHead(302, {
          Location: `/homepage.html?user_id=${sender_id}&contact_id=${receiver_id}`
        });
        res.end();
      });
    });
    return;
  }

  const requestedPath = pathname === '/' ? '/login.html' : pathname;
  const filePath = path.join(rootDir, requestedPath.replace(/^\/+/, ''));

  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    serveFile(res, filePath);
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not Found');
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use. Stop the other process or change the port in index.js.`);
    process.exit(1);
  }
  console.error('Server error:', err);
  process.exit(1);
});

server.listen(port, () => {
  console.log(`Server is listening on http://localhost:${port}`);
});