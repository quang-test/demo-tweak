// LandscapeHUD for jinsb (iOS 27.x / arm64e)
// Displays a Liquid Glass floating pill with current time & battery percentage
// whenever the device is in landscape mode (e.g. fullscreen YouTube).
//
// Design constraints (SKILL.md):
// - No hot hooks at all — runs on a lightweight 1s timer only.
// - No Objective-C blocks passed from JS.
// - Uses native iOS 27 UIGlassEffect when available, falls back to UIBlurEffect.
// - Non-interactive overlay (userInteractionEnabled = false) so video controls always work.
// - Registers whenGone(window, "setHidden:", 1) so SpringBoard hides it if jinsb closes.

let active = true;
let hudWindow = null;
let hudPill = null;
let hudLabel = null;
let lastText = "";
let lastLayoutKey = "";
let lastVisible = false;
let batteryReady = false;

function num(key, fallback) {
  const v = Number(pref(key));
  return Number.isFinite(v) ? v : fallback;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function safeCall(fn, fallback) {
  try {
    return fn();
  } catch (e) {
    log("LandscapeHUD error:", String(e));
    return fallback;
  }
}

// ---------------- time & battery formatting ----------------

function pad2(n) {
  return n < 10 ? "0" + n : String(n);
}

function formatTime() {
  const d = new Date();
  let h = d.getHours();
  const m = pad2(d.getMinutes());
  const s = pad2(d.getSeconds());
  const use24h = !!pref("use24h");
  const showSeconds = !!pref("showSeconds");

  if (!use24h) {
    h = h % 12;
    if (h === 0) h = 12;
  }
  const hh = use24h ? pad2(h) : String(h);
  return showSeconds ? `${hh}:${m}:${s}` : `${hh}:${m}`;
}

function getBatteryText() {
  if (!pref("showBattery")) return "";
  return safeCall(() => {
    const UIDevice = cls("UIDevice");
    if (!UIDevice) return "";
    const dev = UIDevice.currentDevice();
    if (!dev) return "";
    if (!batteryReady) {
      dev.setBatteryMonitoringEnabled_(true);
      batteryReady = true;
    }
    const level = Number(dev.batteryLevel());
    if (!Number.isFinite(level) || level < 0) return "";
    const pct = Math.round(level * 100);
    const state = Number(dev.batteryState()); // 2 = charging, 3 = full
    const icon = state === 2 ? "⚡" : state === 3 ? "🔋" : "";
    return `${icon}${pct}%`;
  }, "");
}

function buildDisplayText() {
  const t = formatTime();
  const b = getBatteryText();
  return b ? `${t}  •  ${b}` : t;
}

// ---------------- orientation & frontmost app detection ----------------

function hasMethod(obj, sel) {
  if (!obj) return false;
  try {
    return !!obj.respondsToSelector_(sel);
  } catch (e) {
    return false;
  }
}

function getOrientation() {
  return safeCall(() => {
    const app = cls("UIApplication")?.sharedApplication();
    if (app && hasMethod(app, "activeInterfaceOrientation")) {
      const o = Number(app.activeInterfaceOrientation());
      if (o >= 1 && o <= 4) return o;
    }
    return 0;
  }, 0);
}

function isLandscape() {
  const o = getOrientation();
  if (o === 3 || o === 4) return true;
  if (o === 1 || o === 2) return false;

  // Fallback: check main screen bounds
  return safeCall(() => {
    const screen = cls("UIScreen")?.mainScreen();
    if (!screen) return false;
    const b = screen.bounds();
    return Array.isArray(b) && b.length === 4 && b[2] > b[3];
  }, false);
}

function isYouTubeFrontmost() {
  return safeCall(() => {
    const app = cls("UIApplication")?.sharedApplication();
    if (!app || !hasMethod(app, "_accessibilityFrontMostApplication")) return false;
    const front = app._accessibilityFrontMostApplication();
    if (!front || !hasMethod(front, "bundleIdentifier")) return false;
    return String(front.bundleIdentifier()) === "com.google.ios.youtube";
  }, false);
}

// ---------------- Liquid Glass HUD creation ----------------

function findActiveScene() {
  return safeCall(() => {
    const app = cls("UIApplication")?.sharedApplication();
    if (!app || !hasMethod(app, "connectedScenes")) return null;
    const scenes = app.connectedScenes();
    if (!scenes || !hasMethod(scenes, "allObjects")) return null;
    const arr = scenes.allObjects();
    if (!Array.isArray(arr)) return null;
    const UIWindowScene = cls("UIWindowScene");
    for (const s of arr) {
      if (!s) continue;
      if (UIWindowScene && hasMethod(s, "isKindOfClass:") && !s.isKindOfClass_(UIWindowScene)) continue;
      const state = hasMethod(s, "activationState") ? Number(s.activationState()) : -1;
      if (state === 0) return s; // UISceneActivationStateForegroundActive
    }
    for (const s of arr) {
      if (s && (!UIWindowScene || (hasMethod(s, "isKindOfClass:") && s.isKindOfClass_(UIWindowScene)))) return s;
    }
    return null;
  }, null);
}

function makeGlassEffect() {
  // Prefer native iOS 27 Liquid Glass (UIGlassEffect), fallback to UIBlurEffect
  const UIGlassEffect = cls("UIGlassEffect");
  if (UIGlassEffect) {
    try {
      const fx = UIGlassEffect.effectWithStyle_(0); // regular clear glass
      if (fx) {
        if (hasMethod(fx, "setInteractive:")) fx.setInteractive_(false);
        return fx;
      }
    } catch (e) {
      // Fallback below
    }
  }
  const UIBlurEffect = cls("UIBlurEffect");
  if (UIBlurEffect) {
    // 16 = UIBlurEffectStyleSystemUltraThinMaterialDark
    return UIBlurEffect.effectWithStyle_(16);
  }
  return null;
}

function ensureHUD() {
  if (hudWindow && hudPill && hudLabel) return true;
  return safeCall(() => {
    const UIWindow = cls("UIWindow");
    const UIVisualEffectView = cls("UIVisualEffectView");
    const UILabel = cls("UILabel");
    const UIColor = cls("UIColor");
    const UIFont = cls("UIFont");
    if (!UIWindow || !UIVisualEffectView || !UILabel || !UIColor || !UIFont) {
      log("LandscapeHUD: missing UIKit classes");
      return false;
    }

    const scene = findActiveScene();
    let win = null;
    if (scene) {
      win = UIWindow.alloc().initWithWindowScene_(scene);
    } else {
      win = UIWindow.alloc().initWithFrame_([0, 0, device.width, device.height]);
    }
    if (!win) return false;

    win.setWindowLevel_(2200);
    win.setUserInteractionEnabled_(false);
    win.setBackgroundColor_(UIColor.clearColor());
    win.setClipsToBounds_(false);
    win.setHidden_(true);
    whenGone(win, "setHidden:", 1);

    const effect = makeGlassEffect();
    const pill = effect
      ? UIVisualEffectView.alloc().initWithEffect_(effect)
      : UIVisualEffectView.alloc().initWithFrame_([0, 0, 120, 28]);
    if (!pill) return false;

    pill.setUserInteractionEnabled_(false);
    pill.setClipsToBounds_(true);
    pill.setBackgroundColor_(UIColor.colorWithWhite_alpha_(0.08, 0.22));

    const layer = pill.layer();
    if (layer) {
      layer.setCornerRadius_(14);
      layer.setBorderWidth_(0.75);
      const borderColor = UIColor.colorWithWhite_alpha_(1.0, 0.32).CGColor();
      if (borderColor) layer.setBorderColor_(borderColor);
    }

    const label = UILabel.alloc().initWithFrame_([0, 0, 120, 28]);
    if (!label) return false;
    label.setUserInteractionEnabled_(false);
    label.setTextAlignment_(1); // NSTextAlignmentCenter
    label.setTextColor_(UIColor.colorWithWhite_alpha_(1.0, 0.96));
    label.setBackgroundColor_(UIColor.clearColor());
    const font = UIFont.monospacedDigitSystemFontOfSize_weight_(13, 0.23); // semibold
    if (font) label.setFont_(font);

    const content = pill.contentView();
    if (content) {
      content.addSubview_(label);
    } else {
      pill.addSubview_(label);
    }

    win.addSubview_(pill);

    hudWindow = win;
    hudPill = pill;
    hudLabel = label;
    lastText = "";
    lastLayoutKey = "";
    lastVisible = false;
    return true;
  }, false);
}

function updateLayoutAndText(text) {
  safeCall(() => {
    const screen = cls("UIScreen")?.mainScreen();
    const b = screen ? screen.bounds() : [0, 0, device.height, device.width];
    const screenW = Math.max(b[2], b[3]); // landscape width
    const screenH = Math.min(b[2], b[3]); // landscape height

    const pos = String(pref("position") || "Góc trên phải");
    const ox = clamp(num("offsetX", 16), 0, 120);
    const oy = clamp(num("offsetY", 12), 0, 80);
    const fontSize = clamp(num("fontSize", 13), 10, 20);
    const pillH = clamp(num("pillHeight", 28), 22, 42);
    const opacity = clamp(num("glassOpacity", 0.92), 0.3, 1.0);

    // Estimate width cleanly without extra text-measurement bridge calls
    const charW = fontSize * 0.62;
    const pillW = Math.round(Math.max(76, text.length * charW + 24));

    let x = screenW - pillW - ox;
    if (pos === "Góc trên trái") {
      x = ox;
    } else if (pos === "Giữa trên") {
      x = Math.round((screenW - pillW) / 2);
    }
    const y = oy;

    const layoutKey = `${screenW}x${screenH}|${x},${y},${pillW}x${pillH}|${fontSize}|${opacity}`;

    if (text !== lastText) {
      hudLabel.setText_(text);
      lastText = text;
    }

    if (layoutKey !== lastLayoutKey) {
      const UIFont = cls("UIFont");
      if (UIFont) {
        const font = UIFont.monospacedDigitSystemFontOfSize_weight_(fontSize, 0.23);
        if (font) hudLabel.setFont_(font);
      }

      hudWindow.setFrame_([x, y, pillW, pillH]);
      hudPill.setFrame_([0, 0, pillW, pillH]);
      hudLabel.setFrame_([0, 0, pillW, pillH]);
      hudPill.setAlpha_(opacity);

      const layer = hudPill.layer();
      if (layer) layer.setCornerRadius_(pillH / 2);

      lastLayoutKey = layoutKey;
    }
  });
}

function setVisible(show) {
  if (!hudWindow) return;
  if (show === lastVisible) return;
  hudWindow.setHidden_(!show);
  lastVisible = show;
}

function tick() {
  const shouldShow =
    active &&
    !!pref("enabled") &&
    isLandscape() &&
    (!pref("onlyYouTube") || isYouTubeFrontmost());

  if (!shouldShow) {
    setVisible(false);
    return;
  }

  if (!ensureHUD()) return;
  updateLayoutAndText(buildDisplayText());
  setVisible(true);
}

// ---------------- lifecycle ----------------

log("LandscapeHUD loaded on", device.model, "iOS", device.system);
tick();
onPrefs(() => {
  lastLayoutKey = "";
  tick();
});
onSwitch(state => {
  active = state;
  if (!active) setVisible(false);
  else tick();
});
every(1, tick);
