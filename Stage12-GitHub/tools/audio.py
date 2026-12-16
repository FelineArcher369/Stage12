"""Build the compact sound banks. The browser uses the checked-in output.
Requires Python, numpy, scipy, soundfile and imageio-ffmpeg.
"""
from pathlib import Path
import subprocess
import numpy as np
import scipy.signal as signal
import scipy.ndimage as nd
import soundfile as sf
import imageio_ffmpeg

root = Path(__file__).resolve().parents[1]
out = root / 'src/audio'
out.mkdir(parents=True, exist_ok=True)
cache = root / '.artifacts/audio/source'
cache.mkdir(parents=True, exist_ok=True)
# CC0 field recordings. See public/credits/assets.txt for the original pages.
sources = dict(wrx='273334_4168822', renault='141240_581937', turbo='659544_13241413',
               shift='82807_21830', crash='237375_1502374', skid='271337_2196252',
               gravel='685231_1661766', forest='723913_2008500', night='750874_16236894',
               rain='143120_707115', city='426894_1266177', beach='886409_16682330')
rate = 24000
cycle = rate // 25  # two crank revolutions at 3000 rpm


def cut(name, start, length, stereo=False):
    src = cache / (name + '.mp3')
    if not src.exists():
        key = sources[name]
        url = f'https://cdn.freesound.org/previews/{int(key.split("_")[0]) // 1000}/{key}-hq.mp3'
        tmp = src.with_suffix('.part')
        subprocess.run(['curl', '-fsSL', '--retry', '3', url, '-o', tmp], check=True)
        tmp.replace(src)
    with sf.SoundFile(src) as f:
        f.seek(round(f.samplerate * start))
        a = f.read(round(f.samplerate * length), always_2d=True)
        a = signal.resample_poly(a, rate, f.samplerate, axis=0)[:round(rate * length)]
    return a if stereo else a.mean(axis=1)


def band(a, lo, hi):
    return signal.sosfiltfilt(signal.butter(3, [lo, hi], 'bandpass', fs=rate, output='sos'), a, axis=0)


def level(a, rms=.155):
    a = a - a.mean(axis=0)
    return .94 * np.tanh((rms / np.std(a)) * a / .94)


def join(a, fade):
    # The extra cycles in the source become the overlap, never silence.
    w = np.linspace(0, 1, fade)
    if a.ndim == 2:
        w = w[:, None]
    return np.concatenate((a[-fade:] * np.cos(w * np.pi / 2) + a[:fade] * np.sin(w * np.pi / 2),
                           a[fade:-fade]))


def engine(name, start, length, hz, count, *, order=4, lift=0):
    # Follow a measured harmonic through a changing rev. Demodulate around
    # a rough guide, then use its unwrapped phase as the resampling clock.
    x = cut(name, start, length)
    guide = np.interp(np.arange(len(x)), np.linspace(0, len(x), len(hz)), hz)
    ref = 2 * np.pi * np.cumsum(guide) / rate
    residual = signal.sosfiltfilt(
        signal.butter(3, min(hz) * .092, fs=rate, output='sos'), x * np.exp(-1j * ref))
    phase = (ref + np.unwrap(np.angle(residual))) / (order * 2 * np.pi)
    mid = (phase[0] + phase[-1]) / 2
    target = np.arange((count + 2) * cycle) / cycle + mid - (count + 2) / 2
    assert target[0] > phase[0] and target[-1] < phase[-1], (start, phase[-1] - phase[0])
    x = band(x, 26 if name == 'wrx' else 88, min(9700, min(hz) / order * 415))
    if lift:
        x += lift * band(x, 255, 2900)
    # Tame the microphone level envelope without flattening individual firings.
    power = nd.uniform_filter1d(x*x, int(.10 * rate))
    x /= np.sqrt(np.maximum(x.var() * .16, power))
    y = np.interp(target, phase, x)
    return level(join(y, 2 * cycle))


def align(src, reference):
    # Align the exhaust pulses so the layers reinforce through a crossfade.
    def profile(x):
        return x.reshape((-1, cycle)).mean(axis=0)
    dot = np.fft.ifft(np.conj(np.fft.fft(profile(src))) * np.fft.fft(profile(reference))).real
    return np.roll(src, dot.argmax())


def effect(name, start, duration, low, high, tail, gain):
    a = level(band(cut(name, start, duration), low, high), gain)
    a[:72] *= np.linspace(0, 1, 72)
    fade = round(tail * rate)
    a[-fade:] *= np.linspace(1, 0, fade) ** 1.45
    return a


# Mono regions share a single WAV download. Pad loops with their own wrapped
# samples for Web Audio's interpolation and sample-rate conversion.
idle = engine('wrx', .3, 6.0, [48,48], 31, order=8, lift=.75)
low = align(engine('wrx', 26.34, 1.0, [92,80,68,58,52], 14, lift=2.1), idle)
mid = align(engine('wrx', 16.69, 1.05, [104,92,81,73], 19, order=3, lift=1.6), low)
high = align(engine('wrx', 25.03, 1.09, [113,107,96,85,75], 28, order=3, lift=1.3), mid)
intake = align(engine('renault', 48.38, 1.23, [180,186,191,194], 48), high)
clips = {
    'idle': idle, 'low': low, 'mid': mid, 'high': high, 'intake': intake,
    'gravel': level(join(band(cut('gravel', 8, 4.5), 295, 7900), rate // 2), .125),
    'skid': level(join(band(cut('skid', .42, 1), 365, 5900), rate // 5), .16),
    'shift': effect('shift', 1.487, .19, 180, 4900, .11, .14),
    'vent': effect('turbo', .907, .61, 1560, 9200, .28, .11),
    'impact': effect('crash', .382, .96, 42, 8400, .38, .152),
}
bank, index, pos = [], [], 0
for key, a in clips.items():
    pad = round(rate * .01)
    index.append(f'  {key}: [{(pos+pad)/rate:g}, {len(a)/rate:g}],')
    padded = np.pad(a, pad, mode='wrap')
    bank.append(padded)
    pos += len(padded)
    print(key, len(a)/rate, 's  rms', np.std(a).round(3), 'peak', abs(a).max().round(3))
sf.write(out / 'rally.wav', np.concatenate(bank), rate, subtype='PCM_16')
(out / 'clips.ts').write_text('// Generated by tools/audio.py. Offset and length in rally.wav, in seconds.\n'
    'export const clips = {\n' + '\n'.join(index) + '\n} as const\n')

for name, start, length, hp in [('forest', .25, 24, 120), ('night', 21, 21, 190),
                                ('city', 24, 24, 68), ('beach', 31, 26, 84), ('rain', 11, 15, 110)]:
    a = band(cut(name, start, length+2, stereo=True), hp, 9700)
    if name == 'forest':
        # Keep nearby chirps from overwhelming the quiet canopy underneath.
        power = nd.uniform_filter1d((a*a).mean(axis=1), rate//4)
        a /= np.maximum(power, 1.e-4)[:, None] ** .38
    a = level(join(a, 2*rate), .098)
    a = np.pad(a, ((rate//4,rate//4), (0,0)), mode='wrap')
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), '-hide_banner', '-loglevel', 'error', '-y',
                    '-f', 'f32le', '-ar', str(rate), '-ac', '2', '-i', '-', '-c:a', 'libmp3lame',
                    '-b:a', '80k', str(out / (name + '.mp3'))], input=a.astype('<f4').tobytes(), check=True)
