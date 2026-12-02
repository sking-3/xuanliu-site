'use strict';

function extractResearchOpinions(text) {
  const sentences = text.slice(0, 12000).split(/(?<=[。！？；!?;])|\n+|(?<=\.)\s+(?=[A-Z])/u);
  const results = new Map();
  for (const part of sentences) {
    const quote = part.trim();
    if (!quote || results.has(quote)) continue;
    const question = /[？?]$|有待(?:验证|确认)|仍需(?:核实|观察|确认|验证)|尚待|待核实|remains to be seen|needs verification/i.test(quote);
    const risk = /风险|不确定|承压|失效|取决于|前提是|若未|downside risk|uncertain|depends on/i.test(quote);
    const against = /看空|不看好|下调(?:预期|估值|评级|目标价)|低于预期|高估|bearish|overvalued|downgraded/i.test(quote);
    const support = /(?<!不)看好|看多|上调(?:预期|估值|评级|目标价)|超出预期|低估|bullish|undervalued|upgraded/i.test(quote);
    const opinion = /认为|预计|预期|判断|展望|倾向于|目标价|we expect|we believe|in our view|forecast/i.test(quote);
    if (question) results.set(quote, '待核问题');
    else if (risk || (against && support)) results.set(quote, '风险与条件');
    else if (against) results.set(quote, '反向观点');
    else if (support) results.set(quote, '支持观点');
    else if (opinion) results.set(quote, '核心判断');
  }
  return {
    items: Array.from(results, ([quote, label]) => ({quote, label})).slice(0, 24),
    total: results.size
  };
}

if (typeof module === 'object' && module.exports) module.exports = extractResearchOpinions;
else window.BooksResearchOpinions = extractResearchOpinions;
