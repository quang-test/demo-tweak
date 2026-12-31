// VisibleIsland for jinsb (iOS 27.x / arm64e)
// Ported from ethxnn88/VisibleIsland (Tweak.xm) to jinsb's JS runtime.
//
// Notes:
// - Structs in jinsb are flat arrays: CGRect = [x, y, w, h], CGAffineTransform = [a, b, c, d, tx, ty].
// - Every private class/selector is checked before hooking or calling for iOS 27 safety.
// - No Objective-C blocks are passed from JS.
// - SBFTouchPassThroughView is NOT hooked globally (too hot on main thread); instead we walk
//   the subviews of SBSystemApertureWindow on apply / refresh timer.

let active = true;

// Known notch offset table from VisibleIsland (fallback to 22.5 on newer/unknown models)
const ISLAND_Y_OFFSETS = {
  "iPhone10,3": 20.5, // iPhone X
  "iPhone10,6": 20.5, // iPhone X
  "iPhone11,2": 20.5, // iPhone XS
  "iPhone12,3": 20.5, // iPhone 11 Pro
  "iPhone11,6": 22.5, // iPhone XS Max
  "iPhone12,5": 22.5, // iPhone 11 Pro Max
  "iPhone11,8": 22.5, // iPhone XR
  "iPhone12,1": 22.5, // iPhone 11
  "iPhone13,1": 19.5, // iPhone 12 mini
  "iPhone13,2": 21.5, // iPhone 12
  "iPhone13,3": 21.5, // iPhone 12 Pro
  "iPhone13,4": 22.3, // iPhone 12 Pro Max
  "iPhone14,4": 22.5, // iPhone 13 mini
  "iPhone14,5": 24.0, // iPhone 13
  "iPhone14,2": 24.0, // iPhone 13 Pro
  "iPhone14,3": 26.0, // iPhone 13 Pro Max
  "iPhone14,7": 24.0, // iPhone 14
};

const BANNER_Y_OFFSETS = {
  "iPhone10,3": 35,
  "iPhone10,6": 35,
  "iPhone11,2": 35,
  "iPhone12,3": 35,
  "iPhone11,6": 37,
  "iPhone12,5": 37,
  "iPhone11,8": 37,
  "iPhone12,1": 37,
  "iPhone13,1": 33,
  "iPhone13,2": 35,
  "iPhone13,3": 35,
  "iPhone13,4": 38,
  "iPhone14,4": 38,
  "iPhone14,5": 40,
  "iPhone14,2": 40,
  "iPhone14,3": 42,
  "iPhone14,7": 40,
};

function num(key, fallback) {
  const v = Number(pref(key));
  return Number.isFinite(v) ? v : fallback;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function hasClass(name) {
  return !!cls(name);
}

function defaultIslandY() {
  return ISLAND_Y_OFFSETS[device.model] ?? 22.5;
}

function defaultBannerY() {
  return BANNER_Y_OFFSETS[device.model] ?? 38;
}

function safeCall(fn) {
  try {
    fn();
  } catch (e) {
    log("VisibleIsland error:", String(e));
  }
}

// ---------------- core view mutators ----------------

function applyWindow(win, on) {
  if (!win) return;
  const fixEnabled = on && !!pref("fixEnabled");
  const posEnabled = on && !!pref("posEnabled");
  const scaleEnabled = on && !!pref("scaleEnabled");
  const scale = clamp(num("scale", 1.0), 0.5, 1.5);
  const xPos = num("xPos", 0);
  const yPos = num("yPos", defaultIslandY());

  if (scaleEnabled) {
    win.setTransform_([scale, 0, 0, scale, 0, 0]);
  } else {
    win.setTransform_([1, 0, 0, 1, 0, 0]);
  }

  const frame = win.frame();
  if (!Array.isArray(frame) || frame.length !== 4) return;
  let [x, y, w, h] = frame;

  if (scaleEnabled && fixEnabled) {
    y = defaultIslandY() / scale;
  } else if (scaleEnabled && posEnabled) {
    y = yPos / scale;
    if (xPos !== 0) x = xPos / scale;
  } else if (fixEnabled) {
    y = defaultIslandY();
  } else if (posEnabled) {
    x = xPos;
    y = yPos;
  } else if (!on) {
    x = 0;
    y = 0;
  }

  if (x !== frame[0] || y !== frame[1]) {
    win.setFrame_([x, y, w, h]);
  }
}

function applyCurtain(view, on) {
  if (!view) return;
  const shouldHide = on && (!!pref("fixEnabled") || !!pref("posEnabled"));
  whenGone(view, "setHidden:", 0);
  if (view.isHidden() !== shouldHide) {
    view.setHidden_(shouldHide);
  }
}

function applyGainMap(view, on) {
  if (!view) return;
  const shouldHide = on && !!pref("hideEnabled");
  whenGone(view, "setHidden:", 0);
  if (view.isHidden() !== shouldHide) {
    view.setHidden_(shouldHide);
  }
}

function applyContentColor(view, on) {
  if (!view) return;
  const colorEnabled = on && !!pref("colorEnabled");
  if (!colorEnabled) {
    if (view.backgroundColor()) {
      view.setBackgroundColor_(null);
    }
    return;
  }
  const UIColor = cls("UIColor");
  if (!UIColor) return;
  const r = clamp(num("red", 0), 0, 1);
  const g = clamp(num("green", 0), 0, 1);
  const b = clamp(num("blue", 0), 0, 1);
  const a = clamp(num("alpha", 1), 0.1, 1);
  const color = UIColor.colorWithRed_green_blue_alpha_(r, g, b, a);
  if (color) view.setBackgroundColor_(color);
}

// Safer alternative to hooking SBFTouchPassThroughView.layoutSubviews globally:
// walk subviews inside SBSystemApertureWindow only.
function walkAperturePassThrough(root, depth, on) {
  if (!root || depth > 6) return;
  const subviews = root.subviews();
  if (!Array.isArray(subviews)) return;

  const transEnabled = on && !!pref("transEnabled");
  const lineDisabled = on && !!pref("lineDisabled");
  const alpha = clamp(num("alpha", 1), 0.1, 1);

  if (String(root.class()) === "SBFTouchPassThroughView" && subviews.length === 4) {
    const lineView = subviews[1];
    const targetSubview = subviews[2];
    if (lineView) {
      whenGone(lineView, "setHidden:", 0);
      if (lineDisabled && !lineView.isUserInteractionEnabled()) {
        if (!lineView.isHidden()) lineView.setHidden_(true);
      } else if (!lineDisabled && lineView.isHidden()) {
        lineView.setHidden_(false);
      }
    }
    if (targetSubview && !targetSubview.isUserInteractionEnabled()) {
      const desired = transEnabled ? alpha : 1.0;
      if (Math.abs(targetSubview.alpha() - desired) > 0.01) {
        targetSubview.setAlpha_(desired);
      }
    }
    return;
  }

  for (const child of subviews) {
    walkAperturePassThrough(child, depth + 1, on);
  }
}

function adjustBannerFrame(frame, on) {
  if (!Array.isArray(frame) || frame.length !== 4) return frame;
  const notificationFix = on && !!pref("notificationFix");
  const notEnabled = on && !!pref("notEnabled");
  if (!notificationFix && !notEnabled) return frame;

  const w = frame[2] > 0 ? frame[2] : device.width;
  const h = frame[3] > 0 ? frame[3] : device.height;
  if (notificationFix) {
    return [0, defaultBannerY(), w, h];
  }
  return [num("xNot", 0), num("yNot", 40), w, h];
}

function applyAll(on) {
  safeCall(() => {
    if (hasClass("SBSystemApertureWindow")) {
      for (const win of views("SBSystemApertureWindow")) {
        applyWindow(win, on);
        if (on || pref("transEnabled") || pref("lineDisabled")) {
          walkAperturePassThrough(win, 0, on);
        }
      }
    }
  });

  safeCall(() => {
    if (hasClass("_SBSystemApertureMagiciansCurtainView")) {
      for (const v of views("_SBSystemApertureMagiciansCurtainView")) applyCurtain(v, on);
    }
  });

  safeCall(() => {
    if (hasClass("_SBGainMapView")) {
      for (const v of views("_SBGainMapView")) applyGainMap(v, on);
    }
  });

  safeCall(() => {
    if (hasClass("_SBSystemApertureContainerViewContentView")) {
      for (const v of views("_SBSystemApertureContainerViewContentView")) applyContentColor(v, on);
    }
  });

  safeCall(() => {
    if (hasClass("SBBannerWindow")) {
      for (const w of views("SBBannerWindow")) {
        const cur = w.frame();
        const next = adjustBannerFrame(cur, on);
        if (Array.isArray(cur) && Array.isArray(next) && (cur[0] !== next[0] || cur[1] !== next[1])) {
          w.setFrame_(next);
        }
      }
    }
  });
}

// ---------------- hooks (only installed if class exists on iOS 27) ----------------

if (hasClass("SBSystemApertureWindow")) {
  hook("SBSystemApertureWindow", "layoutSubviews", (self, orig) => {
    orig();
    if (!active || !self) return;
    safeCall(() => applyWindow(self, true));
  });
} else {
  log("VisibleIsland: SBSystemApertureWindow not found on iOS", device.system);
}

if (hasClass("_SBSystemApertureMagiciansCurtainView")) {
  hook("_SBSystemApertureMagiciansCurtainView", "didMoveToWindow", (self, orig) => {
    orig();
    if (!self) return;
    safeCall(() => applyCurtain(self, active));
  });
}

if (hasClass("_SBGainMapView")) {
  hook("_SBGainMapView", "didMoveToWindow", (self, orig) => {
    orig();
    if (!self) return;
    safeCall(() => applyGainMap(self, active));
  });
}

if (hasClass("_SBSystemApertureContainerViewContentView")) {
  hook("_SBSystemApertureContainerViewContentView", "layoutSubviews", (self, orig) => {
    orig();
    if (!active || !self) return;
    safeCall(() => applyContentColor(self, true));
  });
}

if (hasClass("SBBannerWindow")) {
  hook("SBBannerWindow", "frame", (self, orig) => {
    const f = orig();
    if (!active || !self) return f;
    return adjustBannerFrame(f, true);
  });

  hook("SBBannerWindow", "setFrame:", (self, orig, frame) => {
    if (!active || !self) {
      orig(frame);
      return;
    }
    orig(adjustBannerFrame(frame, true));
  });
}

// ---------------- lifecycle ----------------

log("VisibleIsland loaded on", device.model, "iOS", device.system);
applyAll(active);
onPrefs(() => applyAll(active));
onSwitch(state => {
  active = state;
  applyAll(active);
});
every(3, () => {
  if (active) applyAll(true);
});
