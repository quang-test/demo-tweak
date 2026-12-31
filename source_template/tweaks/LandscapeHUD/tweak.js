// LandscapeHUD 1.0.2 for jinsb (iOS 27.x / arm64e)
// Shows a Liquid Glass floating pill with current time & battery percentage
// when holding the phone in landscape (e.g. fullscreen YouTube).
//
// Uses the exact window/scene/rotation approach from jinsb's own NetHUD & ClipLog:
// - Scene lookup: windowSceneManager.activeDisplayWindowScene -> SBRootFolderView -> connectedScenes
// - Window level: 100000000 (same as NetHUD so it stays above fullscreen video)
// - Rotation: manual frame mapping (clFixed) + CGAffineTransformMakeRotation on the pill
//   because a UIWindow created in SpringBoard stays in upright portrait coordinates.
// - No hot hooks; lightweight 1s timer only. Non-interactive (userInteractionEnabled = false).

let active = true;
let hudWindow = null;
let hudPill = null;
let hudLabel = null;
let lastText = "";
let lastLayoutKey = "";
let lastVisible = false;
let lastOrient = -1;
let batteryReady = false;
let orientReady = false;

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

function hasMethod(obj, sel) {
  if (!obj) return false;
  try {
    return !!obj.respondsToSelector_(sel);
  } catch (e) {
    return false;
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

// ---------------- orientation & scene helpers (from jinsb ClipLog / NetHUD) ----------------

function getOrientation() {
  return safeCall(() => {
    // 1. SpringBoard activeInterfaceOrientation (1=portrait, 2=upsideDown, 3=landscapeRight, 4=landscapeLeft)
    const app = cls("UIApplication")?.sharedApplication();
    if (app && hasMethod(app, "activeInterfaceOrientation")) {
      const ao = Number(app.activeInterfaceOrientation());
      if (ao === 3 || ao === 4) return ao;
    }

    // 2. Fallback: physical device orientation (works when SpringBoard keeps itself portrait)
    const UIDevice = cls("UIDevice");
    if (UIDevice) {
      const dev = UIDevice.currentDevice();
      if (dev) {
        if (!orientReady && hasMethod(dev, "beginGeneratingDeviceOrientationNotifications")) {
          dev.beginGeneratingDeviceOrientationNotifications();
          orientReady = true;
        }
        if (hasMethod(dev, "orientation")) {
          const d = Number(dev.orientation());
          // UIDeviceOrientationLandscapeLeft (3) -> UIInterfaceOrientationLandscapeRight (3)
          // UIDeviceOrientationLandscapeRight (4) -> UIInterfaceOrientationLandscapeLeft (4)
          if (d === 3 || d === 4) return d;
          if (d === 1 || d === 2) return d;
        }
      }
    }

    if (app && hasMethod(app, "activeInterfaceOrientation")) {
      const ao = Number(app.activeInterfaceOrientation());
      if (ao >= 1 && ao <= 4) return ao;
    }
    return 1;
  }, 1);
}

function findActiveScene() {
  return safeCall(() => {
    const app = cls("UIApplication")?.sharedApplication();

    // 1. Same as ClipLog: windowSceneManager -> activeDisplayWindowScene
    if (app && hasMethod(app, "windowSceneManager")) {
      const mgr = app.windowSceneManager();
      if (mgr && hasMethod(mgr, "activeDisplayWindowScene")) {
        const s = mgr.activeDisplayWindowScene();
        if (s) return s;
      }
    }

    // 2. Same as ClipLog fallback: SBRootFolderView -> window -> windowScene
    if (cls("SBRootFolderView")) {
      let any = null;
      for (const v of views("SBRootFolderView")) {
        const w = v && hasMethod(v, "window") ? v.window() : null;
        const s = w && hasMethod(w, "windowScene") ? w.windowScene() : null;
        if (!s) continue;
        if (!any) any = s;
        if (hasMethod(s, "activationState") && Number(s.activationState()) === 0) return s;
      }
      if (any) return any;
    }

    // 3. connectedScenes fallback
    if (app && hasMethod(app, "connectedScenes")) {
      const scenes = app.connectedScenes();
      const arr = scenes && hasMethod(scenes, "allObjects") ? scenes.allObjects() : [];
      if (Array.isArray(arr)) {
        const UIWindowScene = cls("UIWindowScene");
        for (const s of arr) {
          if (!s) continue;
          if (UIWindowScene && hasMethod(s, "isKindOfClass:") && !s.isKindOfClass_(UIWindowScene)) continue;
          if (hasMethod(s, "activationState") && Number(s.activationState()) === 0) return s;
        }
        for (const s of arr) {
          if (s && (!UIWindowScene || (hasMethod(s, "isKindOfClass:") && s.isKindOfClass_(UIWindowScene)))) return s;
        }
      }
    }
    return null;
  }, null);
}

// Convert a rect from interface coordinates (size = screenW x screenH) to upright portrait window coordinates.
function fixedFrame(rx, ry, rw, rh, screenW, screenH, orient) {
  let dx = rx + rw / 2 - screenW / 2;
  let dy = ry + rh / 2 - screenH / 2;
  let w = rw;
  let h = rh;
  let W = screenW;
  let H = screenH;
  let x = dx;
  let y = dy;

  if (orient === 2) {
    x = -dx;
    y = -dy;
  } else if (orient === 3) {
    x = -dy;
    y = dx;
  } else if (orient === 4) {
    x = dy;
    y = -dx;
  }

  if (orient >= 3) {
    const t1 = w; w = h; h = t1;
    const t2 = W; W = H; H = t2;
  }

  return [W / 2 + x - w / 2, H / 2 + y - h / 2, w, h];
}

function rotationMatrix(orient) {
  const angle = orient === 2 ? Math.PI : orient === 3 ? Math.PI / 2 : orient === 4 ? -Math.PI / 2 : 0;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [c, s, -s, c, 0, 0];
}

// ---------------- Liquid Glass HUD creation ----------------

function makeGlassEffect() {
  const UIGlassEffect = cls("UIGlassEffect");
  if (UIGlassEffect && hasMethod(UIGlassEffect, "effectWithStyle:")) {
    try {
      const fx = UIGlassEffect.effectWithStyle_(0); // regular Liquid Glass
      if (fx) {
        if (hasMethod(fx, "setInteractive:")) fx.setInteractive_(false);
        return fx;
      }
    } catch (e) {}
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
    const win = scene
      ? UIWindow.alloc().initWithWindowScene_(scene)
      : UIWindow.alloc().initWithFrame_([0, 0, device.width, device.height]);
    if (!win) {
      log("LandscapeHUD: failed to create UIWindow");
      return false;
    }

    win.setWindowLevel_(100000000.0); // same as NetHUD: above fullscreen video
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
    pill.setBackgroundColor_(UIColor.colorWithWhite_alpha_(0.08, 0.25));

    const layer = pill.layer();
    if (layer) {
      layer.setCornerRadius_(14);
      layer.setBorderWidth_(0.75);
      const borderColor = UIColor.colorWithWhite_alpha_(1.0, 0.35).CGColor();
      if (borderColor) layer.setBorderColor_(borderColor);
    }

    const label = UILabel.alloc().initWithFrame_([0, 0, 120, 28]);
    if (!label) return false;
    label.setUserInteractionEnabled_(false);
    label.setTextAlignment_(1);
    label.setTextColor_(UIColor.colorWithWhite_alpha_(1.0, 0.96));
    label.setBackgroundColor_(UIColor.clearColor());
    const font = UIFont.monospacedDigitSystemFontOfSize_weight_(13, 0.23);
    if (font) label.setFont_(font);

    const content = pill.contentView();
    if (content) content.addSubview_(label);
    else pill.addSubview_(label);

    win.addSubview_(pill);

    hudWindow = win;
    hudPill = pill;
    hudLabel = label;
    lastText = "";
    lastLayoutKey = "";
    lastVisible = false;
    log("LandscapeHUD: HUD ready (scene=" + (scene ? "ok" : "none") + ", glass=" + (effect ? "ok" : "none") + ")");
    return true;
  }, false);
}

function updateLayoutAndText(text, orient) {
  safeCall(() => {
    const portraitW = Math.min(device.width, device.height);
    const portraitH = Math.max(device.width, device.height);
    const isLand = orient === 3 || orient === 4;
    const screenW = isLand ? portraitH : portraitW;
    const screenH = isLand ? portraitW : portraitH;

    const pos = String(pref("position") || "Góc trên phải");
    const ox = clamp(num("offsetX", 16), 0, 120);
    const oy = clamp(num("offsetY", 12), 0, 80);
    const fontSize = clamp(num("fontSize", 13), 10, 20);
    const pillH = clamp(num("pillHeight", 28), 22, 42);
    const opacity = clamp(num("glassOpacity", 0.92), 0.3, 1.0);

    const pillW = Math.round(Math.max(76, text.length * fontSize * 0.62 + 26));

    let x = screenW - pillW - ox;
    if (pos === "Góc trên trái") {
      x = ox;
    } else if (pos === "Giữa trên") {
      x = Math.round((screenW - pillW) / 2);
    }
    const y = oy;

    const winFrame = fixedFrame(x, y, pillW, pillH, screenW, screenH, orient);
    const layoutKey = `${orient}|${winFrame.map(v => Math.round(v)).join(",")}|${pillW}x${pillH}|${fontSize}|${opacity}`;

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

      hudWindow.setFrame_(winFrame);

      // Reset transform before updating bounds/center, then rotate to match interface orientation
      hudPill.setTransform_([1, 0, 0, 1, 0, 0]);
      hudPill.setBounds_([0, 0, pillW, pillH]);
      hudPill.setCenter_(isLand ? [pillH / 2, pillW / 2] : [pillW / 2, pillH / 2]);
      hudPill.setTransform_(rotationMatrix(orient));
      hudPill.setAlpha_(opacity);

      hudLabel.setFrame_([0, 0, pillW, pillH]);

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
  if (!active || !pref("enabled")) {
    setVisible(false);
    return;
  }

  const orient = getOrientation();
  const isLand = orient === 3 || orient === 4;
  const shouldShow = isLand || !!pref("alwaysShow");

  if (orient !== lastOrient) {
    lastOrient = orient;
    log("LandscapeHUD: orient=" + orient + " show=" + shouldShow);
  }

  if (!shouldShow) {
    setVisible(false);
    return;
  }

  if (!ensureHUD()) return;
  updateLayoutAndText(buildDisplayText(), orient);
  setVisible(true);
}

// ---------------- lifecycle ----------------

log("LandscapeHUD 1.0.2 loaded on", device.model, "iOS", device.system);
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
