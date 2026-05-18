require('dotenv').config();

const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

const app = express();

app.use(cors());
app.use(express.json());

// DATABASE
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

// ROOT
app.get('/', (req, res) => {
  res.send('Shark Backend Running');
});

// ACCOUNTS
app.get('/accounts', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM accounts ORDER BY id DESC'
    );

    res.json(result.rows);

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error fetching accounts' });
  }
});

// JOURNAL ENTRY
app.post('/journal-entry', async (req, res) => {
  const { date, description, lines } = req.body;

  let totalDebit = 0;
  let totalCredit = 0;

  lines.forEach(line => {
    totalDebit += Number(line.debit || 0);
    totalCredit += Number(line.credit || 0);
  });

  if (totalDebit !== totalCredit) {
    return res.status(400).json({
      error: 'Debit must equal Credit'
    });
  }

  try {
    const entryResult = await pool.query(
      `INSERT INTO journal_entries (date, description)
       VALUES ($1, $2)
       RETURNING id`,
      [date, description]
    );

    const entryId = entryResult.rows[0].id;

    for (let line of lines) {
      await pool.query(
        `INSERT INTO journal_lines
        (journal_entry_id, account_id, debit, credit)
        VALUES ($1, $2, $3, $4)`,
        [
          entryId,
          line.account_id,
          line.debit || 0,
          line.credit || 0
        ]
      );
    }

    res.json({
      message: 'Journal entry created successfully'
    });

  } catch (err) {
    console.error(err);

    res.status(500).json({
      error: 'Something went wrong'
    });
  }
});

// TRIAL BALANCE
app.get('/trial-balance', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        a.name,
        COALESCE(SUM(j.debit),0) AS total_debit,
        COALESCE(SUM(j.credit),0) AS total_credit
      FROM journal_lines j
      JOIN accounts a ON j.account_id = a.id
      GROUP BY a.name
      ORDER BY a.name
    `);

    res.json(result.rows);

  } catch (err) {
    console.error(err);

    res.status(500).json({
      error: 'Error fetching trial balance'
    });
  }
});

// SALES CREATE
app.post('/sales', async (req, res) => {
  const { customer_id, items, total } = req.body;

  if (!customer_id || !items || items.length === 0) {
    return res.status(400).json({
      error: 'Invalid data'
    });
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const inv = await client.query(
      `INSERT INTO invoices
      (customer_id, total, status)
      VALUES ($1, $2, 'pending')
      RETURNING id`,
      [customer_id, total]
    );

    const invoiceId = inv.rows[0].id;

    for (let item of items) {
      await client.query(
        `INSERT INTO invoice_items
        (invoice_id, description, quantity, rate)
        VALUES ($1,$2,$3,$4)`,
        [
          invoiceId,
          item.description,
          item.quantity,
          item.rate
        ]
      );
    }

    await client.query('COMMIT');

    res.json({
      message: 'Sale created',
      id: invoiceId
    });

  } catch (err) {

    await client.query('ROLLBACK');

    console.error(err);

    res.status(500).json({
      error: 'Failed to create sale'
    });

  } finally {
    client.release();
  }
});

// SALES LIST
app.get('/sales', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        i.*,
        c.name AS customer_name
      FROM invoices i
      JOIN customers c
      ON i.customer_id = c.id
      ORDER BY i.id DESC
    `);

    res.json(result.rows);

  } catch (err) {

    console.error(err);

    res.status(500).json({
      error: 'Error fetching sales'
    });
  }
});

// SERVER
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});