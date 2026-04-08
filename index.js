const express = require('express');
const { Pool } = require('pg');

const app = express();
app.use(express.json());

const pool = new Pool({
  user: 'postgres',
  host: 'localhost',
  database: 'shark_db',
  password: 'jaim99B',
  port: 5432,
});

app.get('/', (req, res) => {
  res.send('Shark Backend Running');
});

app.get('/accounts', async (req, res) => {
  const result = await pool.query('SELECT * FROM accounts');
  res.json(result.rows);
});

app.listen(3000, () => {
  console.log('Server running on port 3000');
});

app.post('/journal-entry', async (req, res) => {
  const { date, description, lines } = req.body;

  // Calculate totals
  let totalDebit = 0;
  let totalCredit = 0;

  lines.forEach(line => {
    totalDebit += line.debit || 0;
    totalCredit += line.credit || 0;
  });

  // Check rule
  if (totalDebit !== totalCredit) {
    return res.status(400).json({ error: 'Debit must equal Credit' });
  }

  try {
    // Insert journal entry
    const entryResult = await pool.query(
      'INSERT INTO journal_entries (date, description) VALUES ($1, $2) RETURNING id',
      [date, description]
    );

    const entryId = entryResult.rows[0].id;

    // Insert lines
    for (let line of lines) {
      await pool.query(
        'INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit) VALUES ($1, $2, $3, $4)',
        [entryId, line.account_id, line.debit || 0, line.credit || 0]
      );
    }

    res.json({ message: 'Journal entry created successfully' });

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  }
});

app.get('/trial-balance', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT 
        a.name,
        SUM(j.debit) AS total_debit,
        SUM(j.credit) AS total_credit
      FROM journal_lines j
      JOIN accounts a ON j.account_id = a.id
      GROUP BY a.name
    `);

    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error fetching trial balance' });
  }
});