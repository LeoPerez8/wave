/**
 * Module initialisation timing (#1592), for measuring only: a Metro polyfill (metro.config.js,
 * bundles made with `EXPO_PUBLIC_WAVE_PERF_MODULES=1`, never one that ships). With inline requires a
 * module's factory runs when one of its imports is first read, often inside a render, so a block
 * the log puts down to "rendering <section>" may be modules loading. This wraps every module's
 * factory and keeps, per module, when it began, how long it took with the modules it loaded
 * meanwhile and without them, and React's commit times (from `reactCommitHook.js`). It prints
 * them to logcat (`ReactNativeJS`) as `WaveModuleInit <json>` lines every 15 s for 90 s after
 * the first timer could be set; `metro.config.js` writes the module ids' paths beside the bundle.
 */
(function (target) {
  var define = target.__d;
  if (typeof define !== "function") return;
  var clock =
    typeof target.nativePerformanceNow === "function"
      ? target.nativePerformanceNow
      : function () {
          return Date.now();
        };
  /** [id, startedAt, total ms, own ms], in the order the factories began. */
  var inits = [];
  var commits = [];
  /** The time the factories running now spent in the ones they loaded. */
  var nested = [];
  var scheduled = false;

  var tapCommits = function () {
    var hook = target.__REACT_DEVTOOLS_GLOBAL_HOOK__;
    if (hook === undefined || hook.__waveModuleTap === true) return;
    var commit = hook.onCommitFiberRoot;
    hook.onCommitFiberRoot = function () {
      commits.push(Math.round(clock() * 10) / 10);
      return commit.apply(this, arguments);
    };
    hook.__waveModuleTap = true;
  };

  var round = function (ms) {
    return Math.round(ms * 10) / 10;
  };

  var dump = function (label) {
    // not UI text: a measurement's logcat lines
    console.log(
      "WaveModuleInit " + JSON.stringify({ label: label, now: round(clock()), date: Date.now() }),
    );
    for (var at = 0; at < inits.length; at += 100)
      console.log("WaveModuleInit " + JSON.stringify({ inits: inits.slice(at, at + 100) }));
    console.log("WaveModuleInit " + JSON.stringify({ commits: commits }));
  };

  var schedule = function () {
    if (scheduled || typeof target.setTimeout !== "function") return;
    scheduled = true;
    var dumps = 0;
    var next = function () {
      dumps += 1;
      dump(dumps * 15 + "s");
      if (dumps < 6) target.setTimeout(next, 15000);
    };
    target.setTimeout(next, 15000);
  };

  tapCommits();

  target.__d = function (factory, id, dependencyMap, name) {
    var timed = function () {
      var startedAt = clock();
      nested.push(0);
      try {
        return factory.apply(this, arguments);
      } finally {
        var total = clock() - startedAt;
        var inner = nested.pop();
        if (nested.length > 0) nested[nested.length - 1] += total;
        inits.push([id, round(startedAt), round(total), round(total - inner)]);
        schedule();
      }
    };
    return define(timed, id, dependencyMap, name);
  };
})(typeof globalThis !== "undefined" ? globalThis : global);
