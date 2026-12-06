# FrontRow Backend & Database Platform Guide (No Docker)

This guide walks you through connecting FrontRow to real **Oracle** and **MongoDB** platforms where you can inspect every table, constraint, PL/SQL object, MongoDB collection, and run live SQL / `mongosh` commands in front of your teacher.

---

## Step 1: Set Up the Oracle Platform

Pick **either** Oracle Cloud Autonomous Database (web-based platform, zero heavy install) **or** local Oracle XE + Oracle SQL Developer.

### Option 1A: Oracle Cloud Autonomous Database (Always Free) + Database Actions Web UI
1. Sign in to **Oracle Cloud Free Tier** (https://www.oracle.com/cloud/free/) and create an **Autonomous Transaction Processing (ATP)** database (`Always Free`).
2. Inside the database details page, click **Database Actions** -> **SQL** (this gives you a full browser SQL Worksheet + Schema Browser where you can show your teacher every table, view, procedure, trigger, index, and query!).
3. To create the `FRONTROW` schema user, open **Database Actions -> SQL** as `ADMIN` and run:
   ```sql
   CREATE USER frontrow IDENTIFIED BY "FrontRow_Db_2026!" QUOTA UNLIMITED ON DATA;
   GRANT CONNECT, RESOURCE, CREATE VIEW, CREATE JOB TO frontrow;
   GRANT DWROLE TO frontrow;
   ```
4. Enable **Database Actions** for `frontrow` (or click **Database Users** in Database Actions -> toggle **REST / Web Access** for `frontrow`) so you can log straight into Database Actions as `frontrow` during your viva.
5. Get your connection string from **Database Connection** in the Oracle Cloud Console:
   - **Easiest (One-way TLS, no wallet needed):** if Mutual TLS (mTLS) is disabled or set to *Allow both*, copy the **TLS** connection string (looks like `adb.ap-mumbai-1.oraclecloud.com:1522/xxxx_high.adb.oraclecloud.com`). Add your PC's IP to **Access Control List (ACL)** in Oracle Cloud Console.
   - **With Wallet (mTLS):** click **Download Client Credentials (Wallet)**, unzip it to e.g. `C:\Dev\FrontRow\wallet`, and set `ORACLE_WALLET_DIR` + `ORACLE_WALLET_PASSWORD` in `backend\.env`.

### Option 1B: Local Oracle Database XE (Windows) + Oracle SQL Developer
1. Install **Oracle Database 21c Express Edition (XE)** for Windows and **Oracle SQL Developer** (free GUI from oracle.com).
2. Open **SQL Developer** (or `sqlplus sys as sysdba`), connect to PDB `XEPDB1` (`localhost:1521/XEPDB1`), and run:
   ```sql
   ALTER SESSION SET CONTAINER = XEPDB1;
   CREATE USER frontrow IDENTIFIED BY "FrontRow_Db_2026!" QUOTA UNLIMITED ON USERS;
   GRANT CONNECT, RESOURCE, CREATE VIEW, CREATE JOB TO frontrow;
   ```
3. Add a new connection in **Oracle SQL Developer** for user `frontrow`, Host `localhost`, Port `1521`, Service name `XEPDB1`.
   - In SQL Developer's left **Connections** panel, you can expand **Tables, Views, Indexes, Procedures, Functions, Triggers** visually for your teacher and run scripts in the SQL Worksheet!

---

## Step 2: Set Up the MongoDB Platform

Pick **either** MongoDB Atlas (Cloud Web UI + Compass) **or** local MongoDB Community + MongoDB Compass.

### Option 2A: MongoDB Atlas (Free Tier) + MongoDB Compass
1. Create a free M0 cluster on **MongoDB Atlas** (https://www.mongodb.com/cloud/atlas).
2. Under **Database Access**, create a database user (e.g. `frontrow` / `FrontRow_Mongo_2026!`).
3. Under **Network Access**, click **Add IP Address** -> **Allow Access from Anywhere (`0.0.0.0/0`)** (or add your current IP).
4. Click **Connect -> Drivers** and copy your URI:
   ```
   mongodb+srv://frontrow:FrontRow_Mongo_2026!@cluster0.xxxxx.mongodb.net/frontrow?retryWrites=true&w=majority
   ```
   *(Make sure `/frontrow` is in the path right before `?`.)*
5. You can inspect the `reviews` collection and run aggregations visually in **MongoDB Atlas -> Browse Collections**, OR connect **MongoDB Compass** (desktop GUI) & **`mongosh`** using that same URI!

### Option 2B: Local MongoDB Community + MongoDB Compass
1. Install **MongoDB Community Server** (includes **MongoDB Compass** GUI) and **mongosh** on Windows.
2. Use `MONGO_URI=mongodb://localhost:27017/frontrow`.
3. Open **MongoDB Compass**, connect to `mongodb://localhost:27017`, and open database `frontrow` -> collection `reviews`.

---

## Step 3: Configure `backend\.env`

Copy `backend\.env.example` to `backend\.env` and fill in your credentials:

```env
ORACLE_USER=frontrow
ORACLE_PASSWORD=FrontRow_Db_2026!
ORACLE_CONNECT_STRING=localhost:1521/XEPDB1
# Leave wallet blank for local XE or Atlas/One-way TLS; set path if using an Oracle Cloud Wallet zip:
ORACLE_WALLET_DIR=
ORACLE_WALLET_PASSWORD=
MONGO_URI=mongodb://localhost:27017/frontrow
JWT_SECRET=frontrow-super-secret-jwt-key-change-me
PORT=4000
FRONTEND_ORIGIN=http://localhost:5173
```

---

## Step 4: Initialize Tables, PL/SQL, Indexes & Seed Data

From `C:\Dev\FrontRow\backend`:

```powershell
# 1. Creates all 20 Oracle tables, constraints, indexes, 4 views, 5 procedures,
#    2 functions, 2 triggers, scheduler job, and MongoDB `reviews` indexes:
npm run db:init

# 2. Seeds 5 demo users, 5 venues (~26k-seat stadium, arena, theatre, ground, hall),
#    24 events, historical bookings/tickets/check-ins, 5 promo codes, and 22 MongoDB reviews:
npm run db:seed
```

To wipe and re-seed from scratch at any time:
```powershell
npm run db:reset
```

---

## Step 5: Run the App & Verify All Test Cases (T01–T13)

1. **Terminal 1 (Backend API):**
   ```powershell
   cd C:\Dev\FrontRow\backend
   npm run dev
   ```
2. **Terminal 2 (Frontend talking to real backend):**
   ```powershell
   cd C:\Dev\FrontRow\frontend
   npm install
   npm run dev:real
   ```
3. Open **http://localhost:5173**.
4. **Terminal 3 (Automated T01–T13 Contract Check):**
   ```powershell
   cd C:\Dev\FrontRow\backend
   npm run verify
   ```

---

## Step 6: What to Show Your Teacher in the Viva

### In Oracle SQL Developer / Oracle Cloud Database Actions
1. Expand the **Tables**, **Views**, **Procedures**, **Functions**, **Triggers**, and **Indexes** folders on the left to show all database objects live in Oracle.
2. Open and run queries from [`backend/db/oracle/05_viva_queries.sql`](../backend/db/oracle/05_viva_queries.sql):
   - Table list & row counts (`USER_TABLES`)
   - Constraints (`CHECK`, `UNIQUE`, `FK`, `PK`) & `UX_TICKETS_LIVE_SEAT` function-based index
   - Live `BOOKINGS`, `TICKETS`, `HOLD_ITEMS`, `EVENT_SEATS`, `AUDIT_LOG` rows created while demoing in the browser!
   - Hierarchical `CONNECT BY PRIOR zone_id = parent_zone_id` tree query
   - All 4 analytical SQL window-function queries (`SUM OVER`, `AVG OVER`, `RANK OVER`, `LAG OVER`)
3. Open [`backend/db/oracle/04_test_and_demo.sql`](../backend/db/oracle/04_test_and_demo.sql) to run:
   - The anonymous PL/SQL test block handling `NO_DATA_FOUND`, `-20001`, `-20010`, `-20020`
   - `EXPLAIN PLAN` + `DBMS_XPLAN.DISPLAY` showing index usage

### In MongoDB Atlas / MongoDB Compass / `mongosh`
1. Open the `frontrow` database -> `reviews` collection in **MongoDB Compass** or **Atlas Browse Collections** to show the seeded + newly created review documents and the 2 indexes (`ix_reviews_event_date`, `ux_reviews_event_user`).
2. Run [`backend/db/mongo/init_reviews.js`](../backend/db/mongo/init_reviews.js) in `mongosh`:
   ```powershell
   mongosh "<YOUR_MONGO_URI>" backend/db/mongo/init_reviews.js
   ```
   to show `find()`, `aggregate()` (`$match` + `$group`), `insertOne()`, `updateOne()`, and `deleteOne()` live.
