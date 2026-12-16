// Change only the 3D drawing buffer. A single missed frame, loading spike or
// background tab should never change the resolution of a race.
export class RaceResolution {
  scale = 1
  private elapsed = 0
  private frames = 0
  private stable = 0
  private recovery = 5

  sample(delta: number, racing: boolean) {
    if (!racing) {
      this.elapsed = this.frames = this.stable = 0
      this.recovery = 5
      return (this.scale = 1)
    }
    if (delta <= 0) return this.scale
    this.frames++
    this.elapsed += Math.min(0.1, delta)
    if (this.elapsed < 1.5) return this.scale
    const fps = this.frames / this.elapsed
    this.elapsed = this.frames = 0
    if (fps < 48) {
      this.scale = this.scale === 1 ? 0.84 : 0.72
      this.stable = 0
    } else if (fps > 56 && this.scale < 1) {
      if (++this.stable >= this.recovery) {
        this.scale = this.scale === 0.72 ? 0.84 : 1
        this.stable = 0
        // Back off if the higher setting turns out to be too demanding.
        this.recovery = Math.min(20, this.recovery * 2)
      }
    } else this.stable = 0
    return this.scale
  }
}
