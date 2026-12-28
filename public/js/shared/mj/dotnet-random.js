// Bit-exact port of .NET's seeded System.Random (Knuth subtractive generator).
// MarkovJunior seeds its runs with it, so matching it means "same seed, same map"
// between the original C# program, Node and every player's browser.
const MBIG = 2147483647, MSEED = 161803398;

export class DotNetRandom {
  constructor(seed) {
    const a = (this.a = new Int32Array(56));
    seed |= 0;
    let mj = MSEED - (seed === -2147483648 ? MBIG : Math.abs(seed));
    // .NET's compat code lets this wrap as int32 and only fixes negatives afterwards
    mj |= 0;
    a[55] = mj;
    let mk = 1, ii = 0;
    for (let i = 1; i < 55; i++) {
      if ((ii += 21) >= 55) ii -= 55;
      a[ii] = mk;
      mk = (mj - mk) | 0;
      if (mk < 0) mk += MBIG;
      mj = a[ii];
    }
    for (let k = 1; k < 5; k++)
      for (let i = 1; i < 56; i++) {
        let n = i + 30;
        if (n >= 55) n -= 55;
        a[i] = (a[i] - a[1 + n]) | 0;
        if (a[i] < 0) a[i] += MBIG;
      }
    this.inext = 0;
    this.inextp = 21;
  }
  _sample() {
    if (++this.inext >= 56) this.inext = 1;
    if (++this.inextp >= 56) this.inextp = 1;
    let r = (this.a[this.inext] - this.a[this.inextp]) | 0;
    if (r === MBIG) r--;
    if (r < 0) r += MBIG;
    this.a[this.inext] = r;
    return r;
  }
  nextDouble() { return this._sample() * (1.0 / MBIG); }
  nextInt() { return this._sample(); }                       // Random.Next()
  next(max) { return Math.trunc(this.nextDouble() * max); }  // Random.Next(max)
}
