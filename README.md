# EventEase Pro

A complete **event planning, booking and organising website**.
Citizens pick an event (or describe their own), choose catering / venue /
decoration / photography / entertainment, customise everything, see the price
update live, accept the terms &amp; conditions and book it. After booking they can
**download a full event summary PDF**. The event organiser (admin) sees every
booking, updates its status and **chats with the customer** inside the site.

Built with **Java as the main language** (backend, pricing engine and PDF
generator) and **HTML, CSS and JavaScript** on the front end. Zero external
Java dependencies — only a JDK is needed.

---

## 1. Features

**Citizen side**
- Register / login as a citizen. **Browsing the whole site needs no login** — you only log in to book or chat.
- Pre-defined event list (Wedding, Birthday, Corporate, Baby Shower, Engagement, Anniversary, Housewarming, Concert / College Fest) **plus an "Other / Custom Event" option** where you type your own event name and description.
- Booking form with location, date, start &amp; end time, guests, phone, name and Gmail/email.
- **Venue arrangement question** — *"I have my own place"*, *"Decorate my home / place"* or *"Please arrange a venue for me"*. The venue packages only appear when you ask us to arrange one.
- **Catering with real dish names** grouped by course (Welcome Drink, Starters, Main Course, Dal &amp; Rice, Breads, Live Counters, Desserts). Select **one or more menus at once** with tick boxes and set the **plates for each** (plates are split across the menus you pick), and **edit every menu** — remove a dish or add your own.
- **Venue finder**: enter your area and guest count and the site lists **venues that can host your guests, nearest to you first**, with capacity and tier. Pick one and it is added to the booking.
- **Guest-based pricing**: the flat services (venue, decoration, photography, entertainment) scale with the **number of guests**, so a 300-guest event costs more than a 50-guest one for the same package.
- **Decoration theme selection** from our available themes, each shown with a **preview image**, or choose **Custom (upload your own)** — describe it and upload a reference image. The chosen theme **image is printed in the booking PDF**.
- Photography &amp; Video and Entertainment/DJ &amp; Lighting packages by budget tier.
- **Live price summary** that recalculates as guests, hours, services, venue arrangement and theme change.
- **Terms &amp; Conditions shown per event**, with a mandatory accept checkbox.
- Payment details section (method, reference number, advance amount).
- **Product gallery** filterable by category and budget (Silver / Gold / Platinum).
- **Chat channel** with the organiser on every booking.
- **Download the full event PDF** — booking id, customer, event, date/time, guests, venue arrangement, theme, the exact customised menu, every service selected, the full price breakdown, payment details, special requests, feedback and the accepted terms.
- "My Bookings" dashboard with status, breakdown and a PDF button.
- A **feedback box** at the end of the booking form for anything else you want to tell us.

**Admin / Organiser side**
- Login with the seeded organiser account.
- Dashboard with stats: total bookings, pending, confirmed, total value, users, event types.
- Table of all bookings with customer contact details, custom event names and selections.
- Change booking status (Pending / Confirmed / Completed / Cancelled).
- See the venue arrangement, theme (with the uploaded reference image), customised menu, special requests and feedback for each booking.
- **Reply to customers** in the chat, and **download any booking's PDF**.

---

## 2. Pricing rules

All rules live in `data/events.json` and are configurable per event:

| Component | How it is charged |
|---|---|
| Organiser base charge | Fixed per event type |
| Guests above the included count | Per head (e.g. Wedding ₹250 / extra guest) |
| Time extension beyond included hours | Per extra hour (e.g. Wedding ₹8,000 / hour) |
| Catering | **Per plate × number of guests** (Veg / Non-Veg menus) |
| Guest band | Flat services (venue, decoration, photography, entertainment) also scale with the guest count - x1.0 up to 50 guests, up to x2.4 above 600 |
| Venue | Chosen from the **venue catalogue** by capacity and area (not a generic package) |
| Decoration | Scaled by the venue's **size and quality** (its decor factor) as well as the event and guests |
| Venue / Decoration / Photography / Entertainment | Flat package price **× a per-event multiplier** |
| Custom decoration theme | A one-off design &amp; setup charge per event |
| GST | 5% on the subtotal |
| Advance | 30% of the total (shown in the summary) |

**Per-event multipliers** are why the same decoration package costs far more for a
wedding than for a birthday:

| Event | Catering | Venue | Decoration | Photography | Entertainment |
|---|---|---|---|---|---|
| Wedding | ×1.6 | ×2.0 | **×2.5** | ×2.0 | ×1.8 |
| Engagement | ×1.4 | ×1.5 | ×1.8 | ×1.7 | ×1.3 |
| Corporate | ×1.5 | ×1.8 | ×1.3 | ×1.5 | ×1.4 |
| Concert / Fest | ×1.4 | ×2.2 | ×1.6 | ×1.6 | ×2.5 |
| Anniversary | ×1.3 | ×1.3 | ×1.4 | ×1.3 | ×1.2 |
| Baby Shower | ×1.1 | ×1.1 | ×1.2 | ×1.1 | ×0.9 |
| Birthday | ×1.0 | ×1.0 | ×1.0 | ×1.0 | ×1.0 |
| Housewarming | ×1.0 | ×1.0 | ×1.0 | ×0.9 | ×0.8 |
| Other / Custom | ×1.2 | ×1.2 | ×1.2 | ×1.2 | ×1.2 |

Example: the *Floral Theme* decoration is ₹45,000 base — it becomes **₹1,12,500 for a
wedding** but stays **₹45,000 for a birthday**.

---

## 3. Folder structure

```
eventease-pro/
├── src/com/eventease/
│   ├── Main.java        # HTTP server, routing, auth, all API endpoints
│   ├── Json.java        # tiny JSON parser / writer (no dependencies)
│   ├── Store.java       # thread-safe file-backed data store
│   ├── Pricing.java     # the pricing engine (multipliers, venue, theme)
│   ├── Pdf.java         # tiny dependency-free PDF writer
│   └── BookingPdf.java  # renders the event booking summary PDF
├── public/              # the website (served by the Java server)
│   ├── index.html       # landing page
│   ├── gallery.html     # product gallery (filter by category + budget)
│   ├── booking.html     # booking form + live price summary + T&C
│   ├── login.html       # login / register (citizens) + organiser note
│   ├── dashboard.html   # citizen "My Bookings" + chat + PDF
│   ├── admin.html       # organiser dashboard + chat + PDF
│   ├── css/style.css
│   └── js/*.js
├── data/                # JSON "database" (auto-created / updated)
│   ├── events.json      # event types, budgets, multipliers, T&C
│   ├── services.json    # catering menus, venue, decor themes, photo, DJ
│   ├── gallery.json     # gallery photos by category + budget
│   ├── users.json       # registered users
│   ├── bookings.json    # bookings
│   ├── messages.json    # chat messages
│   └── uploads/         # custom theme reference images uploaded by customers
├── run.sh               # start script (macOS / Linux)
├── run.bat              # start script (Windows)
└── README.md
```

---

## 4. Requirements

- **JDK 17 or newer** (Java 21 recommended). Nothing else.
  Check with: `java -version` and `javac -version`

---

## 5. How to run it in VS Code

1. **Install the JDK** if you don't have it (e.g. Adoptium Temurin 21).
2. **Unzip** `eventease-pro.zip` anywhere, e.g. `D:\projects\eventease-pro`.
3. Open **VS Code** → `File ▸ Open Folder…` → select the `eventease-pro` folder.
4. (Recommended) Install the **"Extension Pack for Java"** by Microsoft.
5. Open a **Terminal** in VS Code (`Terminal ▸ New Terminal`) — make sure it is
   inside the `eventease-pro` folder (the one with `src`, `public` and `data`).

**Windows**

In **Command Prompt**:
```bat
run.bat
```

In **PowerShell** (note the `.\` prefix — PowerShell does not run a file from the
current folder unless you write `.\` in front of it):
```powershell
.\run.bat
```

Or run the two steps manually (works in both shells):
```bat
mkdir out
javac -d out src\com\eventease\*.java
java -cp out com.eventease.Main 8080
```

**macOS / Linux**
```bash
chmod +x run.sh
./run.sh
```
or manually:
```bash
mkdir -p out
javac -d out src/com/eventease/*.java
java -cp out com.eventease.Main 8080
```

6. When you see `EventEase Pro server running`, open your browser at:

   **http://localhost:8080**

To stop the server press `Ctrl + C` in the terminal.

---

## 6. AI Event Planner (optional LLM setup)

The site includes an **AI Event Planner** page (`ai-planner.html`). A customer describes the
event in plain words and the AI chooses the event type, the services and the theme, and
writes a short plan. Our **own pricing engine** then computes the estimate from those
choices, so the numbers always match the rest of the site.

The AI supports **Google Gemini** (default) and **Anthropic Claude**, called over plain HTTP
from Java - so the project still needs no external libraries.

### The API key is NEVER hard-coded

Set your key in one of two ways.

**Option A - environment variable (recommended)**

```bat
:: Windows Command Prompt
set GEMINI_API_KEY=your-key-here
```
```powershell
# Windows PowerShell
$env:GEMINI_API_KEY="your-key-here"
```
```bash
# macOS / Linux
export GEMINI_API_KEY=your-key-here
```
For Claude, use `ANTHROPIC_API_KEY` instead.

**Option B - local config file** (git-ignored)

Create `data/ai-config.json`:
```json
{ "provider": "gemini", "apiKey": "your-key-here", "model": "gemini-2.0-flash" }
```

Optional overrides: `AI_PROVIDER` (`gemini` or `anthropic`), `AI_MODEL`, `AI_API_KEY`,
`AI_BASE_URL`.

### No key? The site still works

If no key is found, the planner falls back to a **built-in rule-based planner**, so the
feature can be demonstrated offline or in a viva without any account. The page clearly
shows whether the live AI or the built-in planner is being used.

### Where to get a key

- **Google Gemini** - Google AI Studio (`aistudio.google.com`) offers a free API key.
- **Anthropic Claude** - `console.anthropic.com`.

**Never commit your key.** `data/ai-config.json` is already listed in `.gitignore`.

---

## 7. Default login

| Role | Email | Password |
|---|---|---|
| Organiser (admin) | `admin@eventease.in` | `admin123` |

The admin account is created automatically the first time the server starts.
Citizens register themselves from the **login.html** page. Public sign-up always
creates a **citizen** account — the organiser account is fixed.

---

## 8. API reference (quick)

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/register` | Create a citizen account |
| POST | `/api/login` | Log in, returns a token |
| GET  | `/api/me` | Current user |
| GET  | `/api/events` | Event types + pricing rules + multipliers + T&C |
| GET  | `/api/services` | Catering menus, venue, decor themes, photography, DJ |
| GET  | `/api/gallery` | Gallery items |
| GET  | `/api/venues?guests=&area=` | Venues that can host the guests, nearest area first |
| POST | `/api/upload` | Upload a custom theme reference image (login required) |
| POST | `/api/quote` | Live price calculation (no login needed) |
| POST | `/api/bookings` | Create a booking (login required) |
| GET  | `/api/bookings` | List bookings (admin: all, citizen: own) |
| GET  | `/api/bookings/{id}/pdf` | **Download the event summary PDF** |
| POST | `/api/bookings/{id}/status` | Update status (admin) |
| GET  | `/api/messages?bookingId=` | Chat history for a booking |
| POST | `/api/messages` | Send a chat message |
| GET  | `/api/admin/stats` | Dashboard statistics (admin) |
| GET  | `/api/ai/status` | Whether an AI key is configured |
| POST | `/api/ai/plan` | AI Event Planner - turns a plain-language request into a plan + estimate |

Authentication uses a `Bearer <token>` header returned by login / register.

---

## 9. Notes

- Data is stored in plain JSON files under `data/`. Delete a file to reset it
  (the admin account is re-seeded automatically).
- Uploaded theme images are saved in `data/uploads/` and served from `/uploads/...`.
- Passwords are stored in plain text for simplicity — this is a learning / demo
  project, not production-ready security.
- Gallery and background images load from Unsplash, so an internet connection
  gives the best experience (the layout still works without it).

---

## 10. Troubleshooting

**`run.bat : The term 'run.bat' is not recognized...` (PowerShell)**
Normal PowerShell behaviour — prefix with `.\`:
```powershell
.\run.bat
```
Or use Command Prompt, or run the `javac` / `java` commands manually.

**`'javac' is not recognized` / `'java' is not recognized`**
The JDK isn't installed or isn't on your PATH. Install a JDK (Adoptium Temurin
17 or 21), reopen the terminal and check with `java -version`.

**`Address already in use` / port 8080 busy**
Start on another port and open that instead:
```bat
java -cp out com.eventease.Main 8081
```

**Page loads but no events / gallery shown**
The Java server isn't running, or you opened the HTML file directly from disk.
Always open the site through **http://localhost:8080**.

---

*Built with Java + HTML + CSS + JavaScript.*
#   e v e n t e a s e - p r o  
 