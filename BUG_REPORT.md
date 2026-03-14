# Bug Report — Order Management System

## Issue 1: SQL Injection in Customer Search (CRITICAL — Security)

**File:** `backend/src/routes/customers.js`, line 20
**Function:** `GET /api/customers/search`

**What:** The search query is built by concatenating user input directly into a SQL string:
```js
const query = "SELECT * FROM customers WHERE name ILIKE '%" + name + "%'";
```

**Why it matters:** An attacker can pass a value like `%' OR '1'='1` to dump all customers, or use `'; DROP TABLE customers; --` to destroy data. This is an OWASP Top 10 vulnerability that gives an attacker full read/write access to the database.

**Fix:** Use a parameterized query:
```js
const result = await pool.query(
  'SELECT * FROM customers WHERE name ILIKE $1',
  [`%${name}%`]
);
```

---

## Issue 2: N+1 Query Performance Problem (HIGH — Performance)

**File:** `backend/src/routes/orders.js`, lines 14–25
**Function:** `GET /api/orders`

**What:** For each order returned, two additional queries are fired in a loop — one for the customer and one for the product:
```js
for (const order of orders) {
  const customerResult = await pool.query('SELECT name, email FROM customers WHERE id = $1', [...]);
  const productResult  = await pool.query('SELECT name, price FROM products WHERE id = $1', [...]);
}
```
With 100 orders this fires 201 queries. With 1,000 orders — 2,001 queries.

**Why it matters:** Response times grow linearly with order count. Under moderate load this will time out or overload the database.

**Fix:** Use a single JOIN query (already used correctly in `GET /api/orders/:id`):
```js
SELECT o.*, c.name AS customer_name, c.email AS customer_email,
       p.name AS product_name, p.price AS product_price
FROM orders o
JOIN customers c ON o.customer_id = c.id
JOIN products p  ON o.product_id  = p.id
ORDER BY o.created_at DESC
```

---

## Issue 3: Race Condition — Inventory Decrement Not Atomic (HIGH — Data Integrity)

**File:** `backend/src/routes/orders.js`, lines 62–86
**Function:** `POST /api/orders`

**What:** Order creation does three separate operations without a transaction or row-level lock:
1. `SELECT` inventory to check availability
2. `INSERT` the order
3. `UPDATE` inventory to decrement

Two simultaneous requests can both pass step 1 with `inventory = 1`, both insert an order, and both decrement — resulting in `inventory = -1` and two orders fulfilling one item.

**Why it matters:** Overselling. Customers receive confirmation but items can't be shipped. Inventory goes negative, corrupting data.

**Fix:** Wrap the entire operation in a transaction and use `SELECT FOR UPDATE` to lock the row:
```js
const client = await pool.connect();
try {
  await client.query('BEGIN');
  const productResult = await client.query(
    'SELECT * FROM products WHERE id = $1 FOR UPDATE', [product_id]
  );
  // ... check inventory ...
  // ... insert order ...
  await client.query(
    'UPDATE products SET inventory_count = inventory_count - $1 WHERE id = $2',
    [quantity, product_id]
  );
  await client.query('COMMIT');
} catch (e) {
  await client.query('ROLLBACK');
  throw e;
} finally {
  client.release();
}
```

---

## Issue 4: Global Error Handler Returns HTTP 200 on Errors (MEDIUM — Reliability)

**File:** `backend/src/index.js`, lines 23–27

**What:** The Express error handler always responds with `200 OK` and `{ success: true }`, regardless of the actual error:
```js
app.use((err, req, res, next) => {
  console.log('Something happened');
  res.status(200).json({ success: true });
});
```

**Why it matters:** Clients cannot detect server errors. Monitoring systems see all requests as successful. Errors are silently swallowed — the `console.log` message loses the actual error object.

**Fix:**
```js
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});
```

---

## Issue 5: Hardcoded Database Credentials (MEDIUM — Security)

**File:** `backend/src/config/db.js`, lines 4–10

**What:** Database credentials are hardcoded in source code:
```js
const pool = new Pool({
  user: 'admin',
  password: 'admin123',
  ...
});
```

**Why it matters:** Credentials committed to version control are compromised the moment the repo is pushed, cloned, or leaked — even if later removed (they remain in git history). Any developer with repo access has production DB credentials.

**Fix:** Read from environment variables:
```js
const pool = new Pool({
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  host: process.env.DB_HOST || 'db',
  port: parseInt(process.env.DB_PORT || '5432'),
  database: process.env.DB_NAME,
});
```
And pass them in `docker-compose.yml` under `environment:`.

---

## Issue 6: No Status Transition Validation (MEDIUM — Correctness)

**File:** `backend/src/routes/orders.js`, lines 95–110
**Function:** `PATCH /api/orders/:id/status`

**What:** Any status value is accepted with no validation of the transition. A `delivered` order can be set back to `pending`, or an arbitrary string can be stored.

**Why it matters:** Invalid state transitions corrupt business logic. Reports and downstream systems (shipping, billing) may act on incorrect statuses.

**Fix:** Validate the new status is a known value and that the transition is legal:
```js
const VALID_STATUSES = ['pending', 'confirmed', 'shipped', 'delivered', 'cancelled'];
const ALLOWED_TRANSITIONS = {
  pending:   ['confirmed', 'cancelled'],
  confirmed: ['shipped',   'cancelled'],
  shipped:   ['delivered'],
  delivered: [],
  cancelled: [],
};
```

---

## Issue 7: Missing `useEffect` Dependency — Stale Product Info (LOW — Bug)

**File:** `frontend/src/components/CreateOrder.js`, line 27

**What:** The `useEffect` that updates `selectedProductData` lists only `[products]` as a dependency, omitting `selectedProduct`:
```js
useEffect(() => {
  if (selectedProduct) {
    const product = products.find(p => p.id === parseInt(selectedProduct));
    setSelectedProductData(product);
  }
}, [products]); // Missing: selectedProduct
```

**Why it matters:** When the user changes the product dropdown, `selectedProductData` is not updated until `products` re-fetches (which never happens in normal flow). The price/stock preview shows stale info from the previously selected product.

**Fix:** Add `selectedProduct` to the dependency array: `}, [products, selectedProduct]);`

---

## Issue 8: Array Index Used as `key` in Sortable List (LOW — Bug)

**File:** `frontend/src/components/OrderList.js`, line 62

**What:**
```jsx
{sortedOrders.map((order, index) => (
  <tr key={index}>
```

**Why it matters:** When the list is sorted, React uses the key to reconcile DOM nodes. Using the array index means a row that was at position 3 now at position 0 keeps the same key, causing incorrect rendering — inputs retain stale values, animations fire incorrectly, and `select` elements may display wrong statuses.

**Fix:** Use the stable unique identifier: `<tr key={order.id}>`

---

## Issue 9: No Debounce on Customer Search (LOW — Performance)

**File:** `frontend/src/components/CustomerSearch.js`, lines 15–23

**What:** `handleSearch` fires an API call on every keystroke with no debounce.

**Why it matters:** Typing "Aarav" fires 5 requests in rapid succession. At scale (many concurrent users) this causes unnecessary backend load and can trigger rate limiting. Earlier responses arriving after later ones can also cause race conditions where stale results overwrite fresh ones.

**Fix:** Debounce the API call by 300ms, or use an `AbortController` to cancel in-flight requests when a new one starts.

---

## Issue 10: Docker — Backend Starts Before Database Is Ready (LOW — Reliability)

**File:** `docker-compose.yml`, lines 16–23

**What:** `depends_on: db` only waits for the container to start, not for PostgreSQL to be accepting connections. The backend frequently crashes on startup and must be restarted manually.

**Why it matters:** `docker compose up` unreliably starts the application. In CI/CD environments this causes flaky builds.

**Fix:** Add a `healthcheck` to the `db` service and use `depends_on: condition: service_healthy` for the backend:
```yaml
db:
  healthcheck:
    test: ["CMD-SHELL", "pg_isready -U admin -d orderdb"]
    interval: 5s
    timeout: 5s
    retries: 5

backend:
  depends_on:
    db:
      condition: service_healthy
```

---

## Summary Table

| # | Issue | File | Severity | Category |
|---|-------|------|----------|----------|
| 1 | SQL Injection in customer search | `routes/customers.js:20` | Critical | Security |
| 2 | N+1 queries in GET /orders | `routes/orders.js:14` | High | Performance |
| 3 | Race condition in order creation | `routes/orders.js:57` | High | Data Integrity |
| 4 | Error handler returns 200 | `index.js:24` | Medium | Reliability |
| 5 | Hardcoded DB credentials | `config/db.js:4` | Medium | Security |
| 6 | No status transition validation | `routes/orders.js:98` | Medium | Correctness |
| 7 | Missing useEffect dependency | `CreateOrder.js:27` | Low | Bug |
| 8 | Index used as list key | `OrderList.js:62` | Low | Bug |
| 9 | No debounce on search | `CustomerSearch.js:15` | Low | Performance |
| 10 | Docker depends_on not health-aware | `docker-compose.yml` | Low | Reliability |
