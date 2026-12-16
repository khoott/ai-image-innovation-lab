const Pixels = {
  cell(x, y, w, h) {
    return Math.floor(y * 3 / h) * 4 + Math.floor(x * 4 / w);
  },
  edit(source, mask, rgba) {
    const result = source.slice();
    for (let i = 0; i < mask.length; i++) {
      if (mask[i]) result.set(rgba, i * 4);
    }
    return result;
  },
  diff(before, after, mask) {
    const counts = { inside: 0, outside: 0 };
    for (let i = 0; i < mask.length; i++) {
      const p = i * 4;
      if (before[p] !== after[p] || before[p+1] !== after[p+1] ||
          before[p+2] !== after[p+2] || before[p+3] !== after[p+3]) {
        counts[mask[i] ? 'inside' : 'outside']++;
      }
    }
    return counts;
  }
};
if (typeof module !== 'undefined') module.exports = Pixels;
