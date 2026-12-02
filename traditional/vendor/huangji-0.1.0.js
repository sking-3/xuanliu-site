/*! huangji-jingshi 0.1.0 · b2194cb4d70b21cafd8e259fa96059bb5dc8650b · MIT · see huangji-MIT.txt */
"use strict";
var BooksHuangji = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod4) => __copyProps(__defProp({}, "__esModule", { value: true }), mod4);

  // src/schemes/ma-zeng-2020.ts
  var ma_zeng_2020_exports = {};
  __export(ma_zeng_2020_exports, {
    MA_ZENG_2020_EVIDENCE_IDS: () => MA_ZENG_2020_EVIDENCE_IDS,
    MA_ZENG_2020_EVIDENCE_LEVEL: () => MA_ZENG_2020_EVIDENCE_LEVEL,
    MA_ZENG_2020_SCHEME_ID: () => MA_ZENG_2020_SCHEME_ID,
    MA_ZENG_HUI_CODES: () => MA_ZENG_HUI_CODES,
    MA_ZENG_ON_DUTY_CODES: () => MA_ZENG_ON_DUTY_CODES,
    calculateMaZeng2020Allocation: () => calculateMaZeng2020Allocation
  });

  // src/constants.ts
  var YEARS_PER_SHI = 30;
  var SHI_PER_YUN = 12;
  var YUN_PER_HUI = 30;
  var HUI_PER_YUAN = 12;
  var YEARS_PER_YUN = YEARS_PER_SHI * SHI_PER_YUN;
  var YEARS_PER_HUI = YEARS_PER_YUN * YUN_PER_HUI;
  var YEARS_PER_YUAN = YEARS_PER_HUI * HUI_PER_YUAN;
  var YUN_PER_YUAN = YUN_PER_HUI * HUI_PER_YUAN;
  var SHI_PER_HUI = SHI_PER_YUN * YUN_PER_HUI;
  var SHI_PER_YUAN = SHI_PER_HUI * HUI_PER_YUAN;
  var EPOCH_BCE_YEAR = 67017;
  var EPOCH_ASTRONOMICAL_YEAR = 1 - EPOCH_BCE_YEAR;
  var HEAVENLY_STEMS = [
    "\u7532",
    "\u4E59",
    "\u4E19",
    "\u4E01",
    "\u620A",
    "\u5DF1",
    "\u5E9A",
    "\u8F9B",
    "\u58EC",
    "\u7678"
  ];
  var EARTHLY_BRANCHES = [
    "\u5B50",
    "\u4E11",
    "\u5BC5",
    "\u536F",
    "\u8FB0",
    "\u5DF3",
    "\u5348",
    "\u672A",
    "\u7533",
    "\u9149",
    "\u620C",
    "\u4EA5"
  ];

  // src/evidence.ts
  var CORE_EVIDENCE_IDS = [
    "cycle-hierarchy",
    "shi-heads",
    "epoch-bce-67017",
    "coordinate-labels"
  ];

  // src/chronology.ts
  function mod(value, divisor) {
    return (value % divisor + divisor) % divisor;
  }
  function assertPositiveSafeInteger(value, name) {
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new RangeError(`${name}\u5FC5\u987B\u662F\u6B63\u7684\u5B89\u5168\u6574\u6570`);
    }
  }
  function itemAt(items, index) {
    const value = items[mod(index, items.length)];
    if (value === void 0) {
      throw new RangeError("\u5FAA\u73AF\u7D22\u5F15\u8BA1\u7B97\u5931\u8D25");
    }
    return value;
  }
  function stemAt(index) {
    return itemAt(HEAVENLY_STEMS, index);
  }
  function branchAt(index) {
    return itemAt(EARTHLY_BRANCHES, index);
  }
  function toAstronomicalYear(input) {
    if (input.era !== "BCE" && input.era !== "CE") {
      throw new TypeError("era \u5FC5\u987B\u662F BCE \u6216 CE");
    }
    assertPositiveSafeInteger(input.year, "year");
    return input.era === "BCE" ? 1 - input.year : input.year;
  }
  function formatHistoricalYear(input) {
    toAstronomicalYear(input);
    return input.era === "BCE" ? `\u516C\u5143\u524D${input.year}\u5E74` : `\u516C\u5143${input.year}\u5E74`;
  }
  function calculateHuangji(input) {
    const astronomicalYear = toAstronomicalYear(input);
    const offset = astronomicalYear - EPOCH_ASTRONOMICAL_YEAR;
    const ordinalFromEpoch = offset + 1;
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(ordinalFromEpoch)) {
      throw new RangeError("\u8BE5\u5E74\u4EFD\u4E0E\u7EAA\u5143\u8D77\u70B9\u7684\u8DDD\u79BB\u8D85\u51FA\u5B89\u5168\u6574\u6570\u8303\u56F4");
    }
    const yuanZeroBased = Math.floor(offset / YEARS_PER_YUAN);
    const yearZeroBasedInYuan = mod(offset, YEARS_PER_YUAN);
    const yuanNumber = yuanZeroBased + 1;
    const huiZeroBased = Math.floor(yearZeroBasedInYuan / YEARS_PER_HUI);
    const yearZeroBasedInHui = yearZeroBasedInYuan % YEARS_PER_HUI;
    const yunZeroBased = Math.floor(yearZeroBasedInYuan / YEARS_PER_YUN);
    const yunZeroBasedInHui = Math.floor(yearZeroBasedInHui / YEARS_PER_YUN);
    const yearZeroBasedInYun = yearZeroBasedInYuan % YEARS_PER_YUN;
    const shiZeroBased = Math.floor(yearZeroBasedInYuan / YEARS_PER_SHI);
    const shiZeroBasedInHui = Math.floor(yearZeroBasedInHui / YEARS_PER_SHI);
    const shiZeroBasedInYun = Math.floor(yearZeroBasedInYun / YEARS_PER_SHI);
    const yearZeroBasedInShi = yearZeroBasedInYuan % YEARS_PER_SHI;
    const sexagenaryIndex = mod(offset, 60);
    const sexagenaryStem = stemAt(sexagenaryIndex);
    const sexagenaryBranch = branchAt(sexagenaryIndex);
    return {
      input: { ...input },
      displayYear: formatHistoricalYear(input),
      astronomicalYear,
      ordinalFromEpoch,
      yuan: {
        number: yuanNumber,
        stem: stemAt(yuanNumber - 1),
        year: yearZeroBasedInYuan + 1
      },
      hui: {
        number: huiZeroBased + 1,
        branch: branchAt(huiZeroBased),
        year: yearZeroBasedInHui + 1
      },
      yun: {
        number: yunZeroBased + 1,
        numberWithinHui: yunZeroBasedInHui + 1,
        stem: stemAt(yunZeroBased),
        year: yearZeroBasedInYun + 1
      },
      shi: {
        number: shiZeroBased + 1,
        numberWithinHui: shiZeroBasedInHui + 1,
        numberWithinYun: shiZeroBasedInYun + 1,
        branch: branchAt(shiZeroBased),
        year: yearZeroBasedInShi + 1
      },
      sexagenaryYear: {
        index: sexagenaryIndex + 1,
        stem: sexagenaryStem,
        branch: sexagenaryBranch,
        name: `${sexagenaryStem}${sexagenaryBranch}`
      },
      evidenceIds: CORE_EVIDENCE_IDS
    };
  }

  // src/hexagrams.ts
  var DEFINITIONS_BY_FUXI_CODE = [
    [2, "\u5764"],
    [23, "\u5265"],
    [8, "\u6BD4"],
    [20, "\u89C2"],
    [16, "\u8C6B"],
    [35, "\u664B"],
    [45, "\u8403"],
    [12, "\u5426"],
    [15, "\u8C26"],
    [52, "\u826E"],
    [39, "\u8E47"],
    [53, "\u6E10"],
    [62, "\u5C0F\u8FC7"],
    [56, "\u65C5"],
    [31, "\u54B8"],
    [33, "\u9041"],
    [7, "\u5E08"],
    [4, "\u8499"],
    [29, "\u574E"],
    [59, "\u6DA3"],
    [40, "\u89E3"],
    [64, "\u672A\u6D4E"],
    [47, "\u56F0"],
    [6, "\u8BBC"],
    [46, "\u5347"],
    [18, "\u86CA"],
    [48, "\u4E95"],
    [57, "\u5DFD"],
    [32, "\u6052"],
    [50, "\u9F0E"],
    [28, "\u5927\u8FC7"],
    [44, "\u59E4"],
    [24, "\u590D"],
    [27, "\u9890"],
    [3, "\u5C6F"],
    [42, "\u76CA"],
    [51, "\u9707"],
    [21, "\u566C\u55D1"],
    [17, "\u968F"],
    [25, "\u65E0\u5984"],
    [36, "\u660E\u5937"],
    [22, "\u8D32"],
    [63, "\u65E2\u6D4E"],
    [37, "\u5BB6\u4EBA"],
    [55, "\u4E30"],
    [30, "\u79BB"],
    [49, "\u9769"],
    [13, "\u540C\u4EBA"],
    [19, "\u4E34"],
    [41, "\u635F"],
    [60, "\u8282"],
    [61, "\u4E2D\u5B5A"],
    [54, "\u5F52\u59B9"],
    [38, "\u777D"],
    [58, "\u5151"],
    [10, "\u5C65"],
    [11, "\u6CF0"],
    [26, "\u5927\u755C"],
    [5, "\u9700"],
    [9, "\u5C0F\u755C"],
    [34, "\u5927\u58EE"],
    [14, "\u5927\u6709"],
    [43, "\u592C"],
    [1, "\u4E7E"]
  ];
  function mod2(value, divisor) {
    return (value % divisor + divisor) % divisor;
  }
  function assertFuxiCode(code) {
    if (!Number.isInteger(code) || code < 0 || code > 63) {
      throw new RangeError("\u4F0F\u7FB2\u5366\u6570\u5FC5\u987B\u662F 0 \u81F3 63 \u7684\u6574\u6570");
    }
  }
  function assertLineNumber(lineNumber) {
    if (!Number.isInteger(lineNumber) || lineNumber < 1 || lineNumber > 6) {
      throw new RangeError("\u723B\u4F4D\u5FC5\u987B\u662F 1 \u81F3 6 \u7684\u6574\u6570\uFF1B1 \u4E3A\u521D\u723B\uFF0C6 \u4E3A\u4E0A\u723B");
    }
  }
  function hexagramLinesBottomToTop(fuxiCode) {
    assertFuxiCode(fuxiCode);
    return Object.freeze(
      Array.from(
        { length: 6 },
        (_, index) => (fuxiCode & 1 << 5 - index) === 0 ? "yin" : "yang"
      )
    );
  }
  function unicodeHexagram(kingWenNumber) {
    if (!Number.isInteger(kingWenNumber) || kingWenNumber < 1 || kingWenNumber > 64) {
      throw new RangeError("\u6587\u738B\u5366\u5E8F\u5FC5\u987B\u662F 1 \u81F3 64 \u7684\u6574\u6570");
    }
    return String.fromCodePoint(19904 + kingWenNumber - 1);
  }
  var HEXAGRAMS_BY_FUXI_CODE = Object.freeze(
    DEFINITIONS_BY_FUXI_CODE.map(
      ([kingWenNumber, name], fuxiCode) => Object.freeze({
        fuxiCode,
        kingWenNumber,
        name,
        unicode: unicodeHexagram(kingWenNumber),
        linesBottomToTop: hexagramLinesBottomToTop(fuxiCode)
      })
    )
  );
  function getHexagramByFuxiCode(fuxiCode) {
    assertFuxiCode(fuxiCode);
    const hexagram = HEXAGRAMS_BY_FUXI_CODE[fuxiCode];
    if (hexagram === void 0) {
      throw new RangeError("\u4F0F\u7FB2\u5366\u6570\u6CA1\u6709\u5BF9\u5E94\u5366");
    }
    return hexagram;
  }
  function flipHexagramLine(fuxiCode, lineNumber) {
    assertFuxiCode(fuxiCode);
    assertLineNumber(lineNumber);
    return fuxiCode ^ 1 << 6 - lineNumber;
  }
  var PRINCIPAL_FUXI_CODES = Object.freeze([0, 18, 45, 63]);
  var FUXI_CIRCLE_CLOCKWISE_CODES = Object.freeze([
    ...Array.from({ length: 32 }, (_, index) => 31 - index),
    ...Array.from({ length: 32 }, (_, index) => 32 + index)
  ]);
  var PRINCIPAL_CODE_SET = new Set(PRINCIPAL_FUXI_CODES);
  var ON_DUTY_CLOCKWISE_CODES = Object.freeze(
    FUXI_CIRCLE_CLOCKWISE_CODES.filter((code) => !PRINCIPAL_CODE_SET.has(code))
  );
  function isPrincipalHexagram(fuxiCode) {
    assertFuxiCode(fuxiCode);
    return PRINCIPAL_CODE_SET.has(fuxiCode);
  }
  function nextOnDutyCodeClockwise(fuxiCode) {
    assertFuxiCode(fuxiCode);
    const start = FUXI_CIRCLE_CLOCKWISE_CODES.indexOf(fuxiCode);
    if (start < 0) {
      throw new RangeError("\u5366\u6570\u4E0D\u5728\u5148\u5929\u5706\u56FE\u5E8F\u5217\u4E2D");
    }
    for (let step = 1; step <= 64; step += 1) {
      const candidate = FUXI_CIRCLE_CLOCKWISE_CODES[mod2(start + step, FUXI_CIRCLE_CLOCKWISE_CODES.length)];
      if (candidate !== void 0 && !PRINCIPAL_CODE_SET.has(candidate)) {
        return candidate;
      }
    }
    throw new RangeError("\u65E0\u6CD5\u627E\u5230\u4E0B\u4E00\u652F\u503C\u5366");
  }
  function advanceOnDutyCodeClockwise(startFuxiCode, steps) {
    assertFuxiCode(startFuxiCode);
    if (!Number.isSafeInteger(steps)) {
      throw new RangeError("\u63A8\u8FDB\u6B65\u6570\u5FC5\u987B\u662F\u5B89\u5168\u6574\u6570");
    }
    const start = ON_DUTY_CLOCKWISE_CODES.indexOf(startFuxiCode);
    if (start < 0) {
      throw new RangeError("\u8D77\u59CB\u5366\u5FC5\u987B\u662F\u6392\u9664\u56DB\u6B63\u5366\u540E\u7684\u516D\u5341\u503C\u5366\u4E4B\u4E00");
    }
    const result = ON_DUTY_CLOCKWISE_CODES[mod2(start + steps, ON_DUTY_CLOCKWISE_CODES.length)];
    if (result === void 0) {
      throw new RangeError("\u503C\u5366\u63A8\u8FDB\u8BA1\u7B97\u5931\u8D25");
    }
    return result;
  }

  // src/schemes/ma-zeng-2020.ts
  var MA_ZENG_2020_SCHEME_ID = "ma-zeng-2020";
  var MA_ZENG_2020_EVIDENCE_LEVEL = "MODERN_RECONSTRUCTION";
  var MA_ZENG_2020_EVIDENCE_IDS = Object.freeze([
    "sixty-hexagrams-360-lines",
    "four-principal-hexagrams",
    "qiao-2007-annual-sequence",
    "ma-zeng-2020-allocation"
  ]);
  var YEARS_PER_SEASON = 32400;
  var YEARS_PER_TERM_HEXAGRAM = 5400;
  var YEARS_PER_ON_DUTY_HEXAGRAM = 2160;
  var YEARS_PER_YUN_HEXAGRAM = 360;
  var YEARS_PER_JIAZI_HEXAGRAM = 60;
  var SEASON_PRINCIPAL_CODES = Object.freeze([45, 63, 18, 0]);
  var MA_ZENG_HUI_CODES = Object.freeze([
    32,
    48,
    56,
    60,
    62,
    63,
    31,
    15,
    7,
    3,
    1,
    0
  ]);
  function mod3(value, divisor) {
    return (value % divisor + divisor) % divisor;
  }
  function rotateToStart(sequence, startValue) {
    const start = sequence.indexOf(startValue);
    if (start < 0) {
      throw new RangeError("\u65B9\u6848\u8D77\u59CB\u5366\u4E0D\u5728\u516D\u5341\u503C\u5366\u5E8F\u5217\u4E2D");
    }
    return Object.freeze([...sequence.slice(start), ...sequence.slice(0, start)]);
  }
  var MA_ZENG_ON_DUTY_CODES = rotateToStart(
    ON_DUTY_CLOCKWISE_CODES,
    32
  );
  function calculateMaZeng2020Allocation(input) {
    const chronology = calculateHuangji(input);
    const yearZeroBasedInYuan = mod3(
      chronology.ordinalFromEpoch - 1,
      YEARS_PER_YUAN
    );
    const seasonZeroBased = Math.floor(yearZeroBasedInYuan / YEARS_PER_SEASON);
    const yearZeroBasedInSeason = yearZeroBasedInYuan % YEARS_PER_SEASON;
    const seasonPrincipalCode = SEASON_PRINCIPAL_CODES[seasonZeroBased];
    if (seasonPrincipalCode === void 0) {
      throw new RangeError("\u56DB\u5B63\u6B63\u5366\u8BA1\u7B97\u5931\u8D25");
    }
    const termLineZeroBased = Math.floor(
      yearZeroBasedInSeason / YEARS_PER_TERM_HEXAGRAM
    );
    const termCode = flipHexagramLine(
      seasonPrincipalCode,
      termLineZeroBased + 1
    );
    const huiZeroBased = Math.floor(yearZeroBasedInYuan / YEARS_PER_HUI);
    const huiHexagramCode = MA_ZENG_HUI_CODES[huiZeroBased];
    if (huiHexagramCode === void 0) {
      throw new RangeError("\u4F1A\u5366\u8BA1\u7B97\u5931\u8D25");
    }
    const onDutyBlockZeroBased = Math.floor(
      yearZeroBasedInYuan / YEARS_PER_ON_DUTY_HEXAGRAM
    );
    const onDutyCode = MA_ZENG_ON_DUTY_CODES[onDutyBlockZeroBased];
    if (onDutyCode === void 0) {
      throw new RangeError("2160 \u5E74\u503C\u5366\u8BA1\u7B97\u5931\u8D25");
    }
    const yearZeroBasedInOnDuty = yearZeroBasedInYuan % YEARS_PER_ON_DUTY_HEXAGRAM;
    const yunSegmentZeroBased = Math.floor(
      yearZeroBasedInOnDuty / YEARS_PER_YUN_HEXAGRAM
    );
    const yunCode = flipHexagramLine(onDutyCode, yunSegmentZeroBased + 1);
    const yearZeroBasedInYun = yearZeroBasedInOnDuty % YEARS_PER_YUN_HEXAGRAM;
    const jiaziSegmentZeroBased = Math.floor(
      yearZeroBasedInYun / YEARS_PER_JIAZI_HEXAGRAM
    );
    const rawJiaziCode = flipHexagramLine(yunCode, jiaziSegmentZeroBased + 1);
    const skippedPrincipal = isPrincipalHexagram(rawJiaziCode);
    const jiaziCode = skippedPrincipal ? nextOnDutyCodeClockwise(rawJiaziCode) : rawJiaziCode;
    const yearZeroBasedInJiazi = yearZeroBasedInYun % YEARS_PER_JIAZI_HEXAGRAM;
    const annualCode = advanceOnDutyCodeClockwise(
      jiaziCode,
      yearZeroBasedInJiazi
    );
    return {
      scheme: {
        id: MA_ZENG_2020_SCHEME_ID,
        label: "\u9A6C\u632F\u56FD\u3001\u66FE\u534E\u624D 2020 \u5E74\u914D\u8868\u65B9\u6848",
        evidenceLevel: MA_ZENG_2020_EVIDENCE_LEVEL,
        cyclicExtension: true
      },
      chronology,
      positions: {
        yearWithinYuan: yearZeroBasedInYuan + 1,
        season: seasonZeroBased + 1,
        yearWithinSeason: yearZeroBasedInSeason + 1,
        termLine: termLineZeroBased + 1,
        yearWithinTerm: yearZeroBasedInSeason % YEARS_PER_TERM_HEXAGRAM + 1,
        onDutyBlock: onDutyBlockZeroBased + 1,
        yearWithinOnDutyBlock: yearZeroBasedInOnDuty + 1,
        yunSegment: yunSegmentZeroBased + 1,
        yearWithinYunSegment: yearZeroBasedInYun + 1,
        jiaziSegment: jiaziSegmentZeroBased + 1,
        yearWithinJiaziSegment: yearZeroBasedInJiazi + 1
      },
      hexagrams: {
        yuan: getHexagramByFuxiCode(32),
        seasonPrincipal: getHexagramByFuxiCode(seasonPrincipalCode),
        hui: getHexagramByFuxiCode(huiHexagramCode),
        term: getHexagramByFuxiCode(termCode),
        onDuty2160: getHexagramByFuxiCode(onDutyCode),
        yun360: getHexagramByFuxiCode(yunCode),
        rawJiazi60: getHexagramByFuxiCode(rawJiaziCode),
        jiazi60: getHexagramByFuxiCode(jiaziCode),
        annual: getHexagramByFuxiCode(annualCode)
      },
      adjustments: {
        jiaziStartSkippedPrincipal: skippedPrincipal
      },
      evidenceIds: MA_ZENG_2020_EVIDENCE_IDS
    };
  }
  return __toCommonJS(ma_zeng_2020_exports);
})();
