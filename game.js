// McDonald's Store Manager Simulator - Main Game Logic

// --- 1. Utilities ---
const $ = (s, parent = document) => parent.querySelector(s);
const $$ = (s, parent = document) => Array.from(parent.querySelectorAll(s));

// Robust JSON parser for AI responses
function parseRelaxedJSON(str) {
  let text = str.replace(/```json/g, '').replace(/```/g, '').trim();
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  
  if (firstBrace !== -1 && lastBrace > firstBrace) {
     text = text.substring(firstBrace, lastBrace + 1);
  }

  try {
      return JSON.parse(text);
  } catch (e) {
      // Simple recovery for common AI formatting errors
      try { return (new Function(`return ${text}`))(); } catch(err) { }
      console.error("JSON Parse failed", text);
      return null;
  }
}

async function showAlert(type, message) {
  try {
    const x = await import("https://cdn.jsdelivr.net/npm/bootstrap-alert@1/+esm");
    const lines = (message || "").split("<br>");
    x.bootstrapAlert({
      body: lines.length > 1 ? lines.slice(1).join("<br>") : message,
      title: lines.length > 1 ? lines[0] : undefined,
      color: type,
      position: "top-0 end-0",
      replace: true,
      autohide: true,
      delay: 5000
    });
  } catch {
    console.log(`Alert: [${type}] ${message}`);
  }
}

// Dynamic Import Loader
const load = async (lib) => import({
  sb: 'https://esm.sh/@supabase/supabase-js@2',
  llm: 'https://cdn.jsdelivr.net/npm/asyncllm@2/+esm',
  ui: 'https://cdn.jsdelivr.net/npm/bootstrap-llm-provider@1/+esm'
}[lib]);

// --- 2. Configuration & State ---
const CFG_KEY = "bootstrapLLMProvider_openaiConfig";
const SB_CONFIG = {
  url: "https://nnqutlsuisayoqvfyefh.supabase.co",
  key: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5ucXV0bHN1aXNheW9xdmZ5ZWZoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjQwOTM0MzksImV4cCI6MjA3OTY2OTQzOX0.y5M_9F2wKDZ9D0BSlmrObE-JRwkrWVUMMYwKZuz1-fo"
};

const DEFAULT_ACTORS = [
  { id: "jamal", name: "Jamal", role: "Crew Trainer", speed: 8, morale: 80, status: "active" },
  { id: "emma", name: "Emma", role: "Front Counter", speed: 9, morale: 65, status: "active" },
  { id: "raj", name: "Raj", role: "Kitchen Lead", speed: 7, morale: 85, status: "active" },
  { id: "sofia", name: "Sofia", role: "Drive-Thru", speed: 6, morale: 70, status: "active" },
  { id: "marcus", name: "Marcus", role: "Supervisor", speed: 9, morale: 90, status: "active" },
  { id: "lisa", name: "Lisa", role: "Trainee", speed: 4, morale: 95, status: "active" }
];

const gameState = {
  resources: {
    cash: 15000,
    staffMorale: 80,
    inventory: 85,
    equipmentHealth: 95,
    customerSat: 72
  },
  operations: {
    counterQueue: 0,
    counterWait: 0,
    driveThruQueue: 0,
    driveThruWait: 0,
    deliveryQueue: 0,
    kitchenOrders: 0
  },
  actors: [...DEFAULT_ACTORS],
  day: 1,
  gameMinutes: 480, // 8:00 AM
  time: "08:00",
  speed: 1,
  isPaused: false,
  kpis: {
    dailyRevenue: 0,
    dailyTarget: 8500,
    weekRevenue: 0,
    daysCompleted: 0,
    kpisMet: 0
  },
  events: [],
  adminSettings: {
    difficulty: "medium",
    startingCash: 15000,
    staffCount: 6,
    crisisFrequency: 0.3,
    opportunityFrequency: 0.2,
    location: "East London, UK",
    revenueTarget: 8500
  },
  user: null,
  gameTimer: null,
  currentDecision: null
};

let sbClient;

// --- 3. Initialization ---
async function init() {
  try {
    const { createClient } = await load('sb');
    sbClient = createClient(SB_CONFIG.url, SB_CONFIG.key, {
      auth: { detectSessionInUrl: true, persistSession: true, autoRefreshToken: true }
    });
    
    const { data } = await sbClient.auth.getSession();
    updateAuth(data?.session);
    
    sbClient.auth.onAuthStateChange((evt, s) => {
      updateAuth(s);
      if (evt === 'SIGNED_IN') showAlert('success', 'Signed in successfully!');
    });
  } catch (err) { console.warn("Supabase init failed:", err); }

  checkLLMConfig();
  attachEventListeners();
  loadAdminSettings();
}

function checkLLMConfig() {
  const config = getLLMConfig();
  const hasConfig = !!config.baseUrl;
  $('#start-game-btn').disabled = !hasConfig;
  if (!hasConfig) showAlert('warning', '<b>AI Config Required</b><br>Click "Configure AI" to enable the simulation engine.');
}

function getLLMConfig() {
  try { return JSON.parse(localStorage.getItem(CFG_KEY)) || {}; } catch { return {}; }
}

function updateAuth(session) {
  gameState.user = session?.user || null;
  const isAuth = !!gameState.user;
  $('#auth-btn').classList.toggle('d-none', isAuth);
  $('#profile-btn').classList.toggle('d-none', !isAuth);
  $('#signout-btn').classList.toggle('d-none', !isAuth);
}

// --- 4. Event Listeners ---
function attachEventListeners() {
  $('#start-game-btn').addEventListener('click', startGame);
  $('#pause-btn').addEventListener('click', togglePause);
  $('#speed-btn').addEventListener('click', cycleSpeed);
  
  // Quick Actions
  $('#order-inventory-btn').addEventListener('click', () => handleQuickAction('inventory'));
  $('#manage-staff-btn').addEventListener('click', () => handleQuickAction('staff_pep'));
  $('#view-reports-btn').addEventListener('click', () => handleQuickAction('maintenance'));
  $('#call-manager-btn').addEventListener('click', () => handleQuickAction('call_boss'));

  // Admin
  $('#admin-settings-btn').addEventListener('click', () => new bootstrap.Modal($('#admin-modal')).show());
  $('#admin-save-btn').addEventListener('click', saveAdminSettings);
  $$('input[name="difficulty"]').forEach(r => r.addEventListener('change', applyDifficultyPreset));

  // LLM Config
  $('#configure-llm').addEventListener('click', async () => {
    try {
      const { openaiConfig } = await load('ui');
      await openaiConfig({ show: true });
      checkLLMConfig();
    } catch (e) { console.error(e); }
  });
}

function handleQuickAction(action) {
    if(gameState.isPaused) return;

    if (action === 'inventory') {
        if (gameState.resources.cash >= 500) {
            updateResources({ cash: -500, inventory: 20 });
            addActivity("Ordered emergency stock (-£500)");
        } else { showAlert('danger', 'Not enough cash!'); }
    } else if (action === 'staff_pep') {
        updateResources({ staffMorale: 10 });
        addActivity("Gave team pep talk (+Morale)");
    } else if (action === 'maintenance') {
        if (gameState.resources.cash >= 200) {
            updateResources({ cash: -200, equipmentHealth: 15 });
            addActivity("Equipment maintenance performed (-£200)");
        } else { showAlert('danger', 'Not enough cash!'); }
    } else if (action === 'call_boss') {
        generateScenario('opportunity');
    }
}

// --- 5. Game Loop & Logic ---
function startGame() {
  $('#welcome-screen').classList.add('d-none');
  $('#game-screen').classList.remove('d-none');
  
  // Apply Settings
  gameState.resources.cash = gameState.adminSettings.startingCash;
  gameState.kpis.dailyTarget = gameState.adminSettings.revenueTarget;
  
  updateDashboard();
  renderStaff();
  
  addActivity("Store Opened. First shift begins.");
  gameState.isPaused = false;
  
  if (gameState.gameTimer) clearInterval(gameState.gameTimer);
  gameState.gameTimer = setInterval(gameTick, 2000 / gameState.speed); // Tick logic
  
  // Trigger first event soon
  setTimeout(() => generateScenario('opening'), 4000);
}

function gameTick() {
    if (gameState.isPaused) return;
    
    // 1. Advance Time
    gameState.gameMinutes += 15;
    if (gameState.gameMinutes >= 1380) { // 11:00 PM Close
        endOfDay();
        return;
    }
    const hours = Math.floor(gameState.gameMinutes / 60);
    const mins = gameState.gameMinutes % 60;
    gameState.time = `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}`;
    
    // 2. Simulate Operations (The "Clash" Loop)
    const hour = Math.floor(gameState.gameMinutes / 60);
    let traffic = 10;
    if (hour >= 12 && hour <= 14) traffic = 25; // Lunch rush
    if (hour >= 17 && hour <= 19) traffic = 20; // Dinner rush
    
    // Inflow
    gameState.operations.counterQueue += Math.floor(Math.random() * (traffic/3));
    gameState.operations.driveThruQueue += Math.floor(Math.random() * (traffic/4));
    gameState.operations.deliveryQueue += Math.floor(Math.random() * (traffic/5));
    
    // Outflow (Serving) depends on Staff Morale & Equipment
    const speedFactor = (gameState.resources.staffMorale / 100) * (gameState.resources.equipmentHealth / 100);
    const served = Math.floor(8 * speedFactor); 
    
    let ordersServed = 0;
    
    // Serve Counter
    if (gameState.operations.counterQueue > 0) {
        let s = Math.min(gameState.operations.counterQueue, Math.ceil(served/3));
        gameState.operations.counterQueue -= s;
        ordersServed += s;
    }
    // Serve Drive Thru
    if (gameState.operations.driveThruQueue > 0) {
        let s = Math.min(gameState.operations.driveThruQueue, Math.ceil(served/3));
        gameState.operations.driveThruQueue -= s;
        ordersServed += s;
    }
    // Serve Delivery
    if (gameState.operations.deliveryQueue > 0) {
        let s = Math.min(gameState.operations.deliveryQueue, Math.ceil(served/3));
        gameState.operations.deliveryQueue -= s;
        ordersServed += s;
    }
    
    // 3. Update Metrics
    if (ordersServed > 0) {
        const ticket = 12; // Avg ticket £12
        const rev = ordersServed * ticket;
        gameState.kpis.dailyRevenue += rev;
        gameState.kpis.weekRevenue += rev;
        gameState.resources.cash += rev;
        gameState.resources.inventory -= (ordersServed * 0.1);
    }
    
    // Decay
    gameState.resources.equipmentHealth -= 0.05;
    gameState.resources.staffMorale -= 0.05;
    
    // Wait Times
    gameState.operations.counterWait = Math.floor(gameState.operations.counterQueue * 1.5);
    gameState.operations.driveThruWait = Math.floor(gameState.operations.driveThruQueue * 2);
    
    // Random Events
    if (Math.random() < (gameState.adminSettings.crisisFrequency / 20)) generateScenario('crisis');
    
    updateDashboard();
}

// --- 6. AI Scenario Generation ---
async function generateScenario(type) {
    if (gameState.currentDecision) return; // Block duplicates
    togglePause(true); // Pause game for decision

    const { asyncLLM } = await load('llm');
    const cfg = getLLMConfig();
    
    // Fallback if no LLM
    if (!cfg.baseUrl) {
        showPredefinedScenario(type);
        return;
    }

    const context = {
        location: gameState.adminSettings.location,
        stats: gameState.resources,
        kpis: gameState.kpis
    };

    const prompt = `
    Role: Game Engine for McDonald's Manager Sim in ${context.location}.
    Current State: Cash £${Math.floor(context.stats.cash)}, Morale ${Math.floor(context.stats.staffMorale)}%, Rep ${context.stats.customerSat}.
    Task: Generate a "${type}" scenario.
    Format: JSON ONLY. No markdown.
    Structure:
    {
      "title": "Short Title",
      "description": "2 sentences max describing the situation (e.g. fryer broke, karen customer, inspection).",
      "options": [
        { "label": "Action 1 (Cost/Risk)", "effectDesc": "Result description", "cash": -100, "morale": 5, "satisfaction": 0 },
        { "label": "Action 2 (Safe)", "effectDesc": "Result description", "cash": 0, "morale": 0, "satisfaction": -2 },
        { "label": "Action 3 (Risky)", "effectDesc": "Result description", "cash": 0, "morale": -10, "satisfaction": 10 }
      ]
    }`;

    try {
        $('#decision-title').innerText = "Incoming Message...";
        $('#decision-scenario').innerText = "Consulting Area Manager...";
        new bootstrap.Modal($('#decision-modal')).show();

        const messages = [{ role: 'user', content: prompt }];
        let fullRes = "";
        
        // Simple fetch wrapper for LLM since streaming not strictly needed for JSON
        const res = await fetch(`${cfg.baseUrl.replace(/\/$/, '')}/chat/completions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${cfg.apiKey}` },
            body: JSON.stringify({ model: 'gpt-4o-mini', messages })
        });
        const data = await res.json();
        fullRes = data.choices[0].message.content;

        const scenario = parseRelaxedJSON(fullRes);
        if (scenario) renderDecisionModal(scenario);
        else showPredefinedScenario(type);

    } catch (e) {
        console.error(e);
        showPredefinedScenario(type);
    }
}

function showPredefinedScenario(type) {
    const backup = {
        crisis: {
            title: "Deep Fryer Breakdown",
            description: "The main fry vat is smoking. It's Friday rush.",
            options: [
                { label: "Emergency Repair (-£500)", effectDesc: "Fixed immediately.", cash: -500, morale: 5, satisfaction: 5 },
                { label: "Stop Selling Fries", effectDesc: "Customers angry.", cash: 0, morale: -5, satisfaction: -15 },
                { label: "DIY Fix (Risk Safety)", effectDesc: "It works... for now.", cash: 0, morale: -10, satisfaction: 0 }
            ]
        },
        opportunity: {
            title: "West Ham Match Day",
            description: "A huge crowd of fans is approaching.",
            options: [
                { label: "Open Extra Till (Staff overtime)", effectDesc: "Handled the rush.", cash: -100, morale: -5, satisfaction: 10 },
                { label: "Standard Service", effectDesc: "Long queues.", cash: 0, morale: 0, satisfaction: -5 },
                { label: "Raise Prices", effectDesc: "Profitable but rude.", cash: 500, morale: 0, satisfaction: -10 }
            ]
        }
    };
    
    // Choose based on type or random fallback
    const scen = (type === 'opening') 
        ? { title: "First Shift", description: "The store is clean. Team is ready.", options: [{ label: "Let's go!", effectDesc: "Shift started", cash: 0, morale: 5, satisfaction: 5 }] }
        : (backup[type] || backup.crisis);
        
    // Show modal if not already shown
    const modalEl = $('#decision-modal');
    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    modal.show();
    renderDecisionModal(scen);
}

function renderDecisionModal(scenario) {
    $('#decision-title').innerText = scenario.title;
    $('#decision-scenario').innerText = scenario.description;
    
    const container = $('#decision-options');
    container.innerHTML = '';
    
    scenario.options.forEach(opt => {
        const btn = document.createElement('button');
        btn.className = "btn btn-outline-dark text-start p-3 decision-option";
        btn.innerHTML = `<strong>${opt.label}</strong><br><small class="text-muted">${opt.effectDesc}</small>`;
        btn.onclick = () => makeDecision(opt);
        container.appendChild(btn);
    });
}

function makeDecision(option) {
    updateResources({
        cash: option.cash || 0,
        staffMorale: option.morale || 0,
        customerSat: option.satisfaction || 0
    });
    
    addActivity(`Decision: ${option.label}`);
    
    bootstrap.Modal.getInstance($('#decision-modal')).hide();
    gameState.currentDecision = null;
    togglePause(false); // Resume game
}

// --- 7. UI Helpers ---
function updateDashboard() {
    $('#game-day').innerText = gameState.day;
    $('#game-time').innerText = gameState.time;
    
    // Resources
    $('#res-cash').innerText = Math.floor(gameState.resources.cash);
    $('#res-morale').innerText = Math.floor(gameState.resources.staffMorale);
    $('#res-inventory').innerText = Math.floor(gameState.resources.inventory);
    $('#res-satisfaction').innerText = Math.floor(gameState.resources.customerSat);
    $('#res-equipment').innerText = Math.floor(gameState.resources.equipmentHealth);
    
    // KPIs
    $('#daily-revenue').innerText = Math.floor(gameState.kpis.dailyRevenue);
    const target = gameState.kpis.dailyTarget;
    const pct = Math.min(100, (gameState.kpis.dailyRevenue / target) * 100);
    $('#revenue-progress').style.width = `${pct}%`;
    $('#revenue-target').innerText = target;
    
    // Queues
    $('#counter-queue').innerText = gameState.operations.counterQueue;
    $('#drivethru-queue').innerText = gameState.operations.driveThruQueue;
    $('#delivery-queue').innerText = gameState.operations.deliveryQueue;
    
    $('#counter-wait').innerText = `${gameState.operations.counterWait}m`;
    $('#drivethru-wait').innerText = `${gameState.operations.driveThruWait}m`;
    
    // Bars
    $('#counter-capacity').style.width = `${Math.min(100, gameState.operations.counterQueue * 5)}%`;
    $('#drivethru-capacity').style.width = `${Math.min(100, gameState.operations.driveThruQueue * 10)}%`;
    $('#delivery-capacity').style.width = `${Math.min(100, gameState.operations.deliveryQueue * 5)}%`;
    
    $('#time-until-close').innerText = `${Math.floor((1380 - gameState.gameMinutes)/60)}h`;
}

function updateResources(delta) {
    gameState.resources.cash += (delta.cash || 0);
    gameState.resources.staffMorale = Math.min(100, Math.max(0, gameState.resources.staffMorale + (delta.staffMorale || 0)));
    gameState.resources.customerSat = Math.min(100, Math.max(0, gameState.resources.customerSat + (delta.customerSat || 0)));
    gameState.resources.inventory += (delta.inventory || 0);
    gameState.resources.equipmentHealth += (delta.equipmentHealth || 0);
    updateDashboard();
}

function addActivity(text) {
    const feed = $('#activity-feed');
    const div = document.createElement('div');
    div.innerHTML = `<span class="text-primary">[${gameState.time}]</span> ${text}`;
    feed.prepend(div);
}

function renderStaff() {
    const panel = $('#staff-panel');
    panel.innerHTML = '';
    
    gameState.actors.forEach(actor => {
        const div = document.createElement('div');
        let statusClass = actor.morale > 70 ? 'status-active' : (actor.morale > 40 ? 'status-tired' : 'status-sick');
        
        div.className = `staff-card ${statusClass}`;
        div.innerHTML = `
            <div class="d-flex justify-content-between">
                <div class="staff-name">${actor.name}</div>
                <div class="staff-role">${actor.role}</div>
            </div>
            <div class="staff-stats">
                <span class="badge bg-secondary">Speed: ${actor.speed}</span>
                <span class="badge ${actor.morale < 50 ? 'bg-danger' : 'bg-success'}">Morale: ${actor.morale}%</span>
            </div>
        `;
        panel.appendChild(div);
    });
}

function togglePause(forceState) {
    if (typeof forceState === 'boolean') gameState.isPaused = forceState;
    else gameState.isPaused = !gameState.isPaused;
    
    const btn = $('#pause-btn');
    btn.innerHTML = gameState.isPaused ? '<i class="bi bi-play-fill"></i>' : '<i class="bi bi-pause-fill"></i>';
    btn.classList.toggle('btn-outline-warning', gameState.isPaused);
}

function cycleSpeed() {
    const speeds = [1, 2, 4];
    let idx = speeds.indexOf(gameState.speed);
    gameState.speed = speeds[(idx + 1) % speeds.length];
    
    $('#speed-btn').innerHTML = `<i class="bi bi-speedometer2"></i> ${gameState.speed}x`;
    
    // Reset interval
    clearInterval(gameState.gameTimer);
    if (!gameState.isPaused) {
        gameState.gameTimer = setInterval(gameTick, 2000 / gameState.speed);
    }
}

function endOfDay() {
    togglePause(true);
    addActivity(`End of Day ${gameState.day}. Revenue: £${Math.floor(gameState.kpis.dailyRevenue)}`);
    gameState.kpis.dailyRevenue = 0;
    showAlert('info', 'End of Day! Restocking inventory...');
    gameState.resources.inventory = 100; // Auto restock overnight
    
    // Save to Supabase if logged in
    if(gameState.user && sbClient) {
        // Implementation for saving session state would go here
    }
}

// Admin Helpers
function loadAdminSettings() {
    const saved = localStorage.getItem('mcdonalds_admin_settings');
    if (saved) gameState.adminSettings = { ...gameState.adminSettings, ...JSON.parse(saved) };
    
    $('#admin-cash').value = gameState.adminSettings.startingCash;
    $('#admin-staff-count').value = gameState.adminSettings.staffCount;
}

function saveAdminSettings() {
    gameState.adminSettings.startingCash = parseInt($('#admin-cash').value);
    gameState.adminSettings.staffCount = parseInt($('#admin-staff-count').value);
    gameState.adminSettings.crisisFrequency = parseFloat($('#admin-crisis-freq').value);
    gameState.adminSettings.revenueTarget = parseInt($('#admin-revenue-target').value);
    
    localStorage.setItem('mcdonalds_admin_settings', JSON.stringify(gameState.adminSettings));
    bootstrap.Modal.getInstance($('#admin-modal')).hide();
    showAlert('success', 'Settings Saved. Restart game to apply changes fully.');
}

function applyDifficultyPreset(e) {
    const diff = e.target.value;
    if (diff === 'easy') {
        $('#admin-cash').value = 25000;
        $('#admin-crisis-freq').value = 0.1;
    } else if (diff === 'medium') {
        $('#admin-cash').value = 15000;
        $('#admin-crisis-freq').value = 0.3;
    } else {
        $('#admin-cash').value = 5000;
        $('#admin-crisis-freq').value = 0.6;
    }
}

// Start Init
window.addEventListener('load', init);