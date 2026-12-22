/* Realistik ambient occlusion (GTAO — three.js GTAOPass, ekran fəzasında):
   kreslonun yerə toxunduğu yer, künclər, kəsişmələr, obyektlərin bir-birinə saldığı yumşaq kölgə.
   Optimizasiya:
   - AO yarım ölçüdə hesablanır (SCALE), sonra denoise + tam ölçüyə qarışdırılır;
   - render yalnız lazım olanda (konstruktorun "render on demand" döngüsü);
   - telefonda kamera hərəkət edərkən AO-suz çəkilir, kamera dayananda bir AO kadrı verilir;
   - şəffaf / effekt (shader) obyektləri, spritlər AO-nun normal/dərinlik keçidinə düşmür.
   Parametrlər Venue3DFx-dəki fx-dən oxunur: gtao (bool), gtaoIntensity, gtaoRadius (m), gtaoQuality (8 | 16 | 24). */
(function(){
  'use strict';
  var S = null, composer = null, rpass = null, gtao = null, opass = null;
  var lastW = 0, lastH = 0, lastPR = 0, lastKey = '', pending = false, failed = false;
  var SCALE = 0.5;                                                     // AO buferinin ölçüsü (kadrın 0.5 / 0.75 / 1 hissəsi) — fx.gtaoScale
  // denoise keyfiyyəti nümunə sayına görə (çox nümunə → daha geniş və hamar təmizləmə)
  function pdFor(q){ return q >= 32 ? { radius: 10, rings: 3, samples: 24 } : q >= 24 ? { radius: 9, rings: 3, samples: 20 } : { radius: 8, rings: 2, samples: 16 }; }
  function scaleOf(f){ var s = parseFloat(f.gtaoScale); return s >= 0.25 && s <= 1 ? s : 0.5; }
  var touchUi = !!(window.matchMedia && matchMedia('(pointer:coarse)').matches);

  function fx(){ return (window.Venue3DFx && Venue3DFx.getFx) ? Venue3DFx.getFx() : {}; }
  function wanted(f){ return !failed && f.gtao !== false && !!(window.THREE && THREE.GTAOPass && THREE.EffectComposer); }

  function ensure(){
    if (composer) return true;
    var R = S.renderer, sz = R.getDrawingBufferSize(new THREE.Vector2());
    var rt = new THREE.WebGLRenderTarget(sz.x, sz.y, { type: THREE.HalfFloatType, samples: 4 });            // MSAA saxlanılır (kənarlar kələ-kötür olmasın)
    composer = new THREE.EffectComposer(R, rt);
    rpass = new THREE.RenderPass(S.scene, S.camera);
    composer.addPass(rpass);
    gtao = new THREE.GTAOPass(S.scene, S.camera, 2, 2);
    gtao.output = THREE.GTAOPass.OUTPUT.Default;
    var baseSize = gtao.setSize.bind(gtao);
    gtao.setSize = function(w, h){ baseSize(Math.max(1, Math.round(w * SCALE)), Math.max(1, Math.round(h * SCALE))); };
    // şəffaf / shader effektləri (AO ləkələri, işıq konusları, görünməz seçim həcmləri), spritlər, gizmo — AO-nu pozmasın
    var baseOverride = gtao._overrideVisibility.bind(gtao);
    gtao._overrideVisibility = function(){
      baseOverride();
      var cache = this._visibilityCache;
      this.scene.traverse(function(o){
        if (!o.visible) return;
        var m = o.material && (Array.isArray(o.material) ? o.material[0] : o.material);
        if (o.isSprite || (o.userData && o.userData.noAO) || (m && (m.isShaderMaterial || m.colorWrite === false || m.visible === false || (m.transparent && (m.opacity < 0.98 || m.depthWrite === false))))){ o.visible = false; cache.push(o); }
      });
    };
    composer.addPass(gtao);
    opass = new THREE.OutputPass();                                    // ton xəritəsi və rəng sahəsi rendererin öz ayarından (konstruktor: xətti çıxış)
    composer.addPass(opass);
    lastW = lastH = lastPR = 0; lastKey = '';
    return true;
  }
  function syncSize(){
    var R = S.renderer, pr = R.getPixelRatio(), sz = R.getSize(new THREE.Vector2());
    if (sz.x !== lastW || sz.y !== lastH || pr !== lastPR){ composer.setPixelRatio(pr); composer.setSize(sz.x, sz.y); lastW = sz.x; lastH = sz.y; lastPR = pr; }
  }
  function syncParams(f){
    var q = f.gtaoQuality || 16, sc = scaleOf(f), key = [f.gtaoIntensity, f.gtaoRadius, q, sc].join('|');
    if (key === lastKey) return;
    lastKey = key;
    if (sc !== SCALE){ SCALE = sc; lastW = 0; syncSize(); }                                     // ölçü dəyişdi → AO buferləri yenidən
    gtao.blendIntensity = f.gtaoIntensity != null ? f.gtaoIntensity : 1;
    gtao.updateGtaoMaterial({ radius: f.gtaoRadius || 0.5, distanceExponent: 1, thickness: 1, scale: 1, samples: q, distanceFallOff: 1, screenSpaceRadius: false });
    var pd = pdFor(q);
    gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: pd.radius, radiusExponent: 1, rings: pd.rings, samples: pd.samples });
  }

  window.Venue3DAO = {
    init: function(state){ S = state; },
    // true: kadr AO ilə çəkildi; false: adi render lazımdır
    render: function(moving){
      if (!S || !S.renderer || !S.scene || !S.camera) return false;
      var f = fx();
      if (!wanted(f)){ pending = false; return false; }
      if (touchUi && moving){ pending = true; return false; }          // telefon: hərəkətdə AO-suz (axıcılıq), dayananda AO
      try {
        ensure(); syncSize(); syncParams(f);
        rpass.scene = gtao.scene = S.scene; rpass.camera = gtao.camera = S.camera;
        composer.render();
        pending = false;
        return true;
      } catch (err){
        failed = true; console.warn('GTAO söndürüldü:', err);               // köhnə / zəif GPU: AO-suz davam
        return false;
      }
    },
    pending: function(){ return pending; },
    _debug: function(){ return { composer: composer, gtao: gtao, failed: failed }; },
    enabled: function(){ return wanted(fx()); },
    params: function(){ var f = fx(); return { enabled: wanted(f), intensity: f.gtaoIntensity != null ? f.gtaoIntensity : 1, radius: f.gtaoRadius || 0.5, quality: f.gtaoQuality || 16, scale: scaleOf(f) }; },
    dispose: function(){ if (composer){ composer.dispose(); if (gtao) gtao.dispose(); } composer = rpass = gtao = opass = null; }
  };
})();
