"""Compare fixture speech while allowing codec trimming of surrounding silence."""
import array
import math
import sys
import wave


def pcm_signal_stats(path):
    with wave.open(str(path)) as wav:
        assert wav.getframerate() == 16000, 'Expected 16 kHz PCM'
        assert wav.getnchannels() == 1, 'Expected mono PCM'
        assert wav.getsampwidth() == 2, 'Expected 16-bit PCM'
        samples = array.array('h', wav.readframes(wav.getnframes()))
    if sys.byteorder != 'little':
        samples.byteswap()
    active = [i for i, value in enumerate(samples) if abs(value) > 500]
    assert active, 'Captured audio contains no fixture signal'
    first, last = active[0], active[-1]
    window = samples[first:last + 1]
    return {
        'duration': len(samples) / 16000,
        'speech_span': (last - first) / 16000,
        'speech_rms': math.sqrt(sum(value * value for value in window) / len(window)),
    }


def assert_speech_preserved(actual, fixture):
    # Opus may discard leading/trailing silence; the speech must survive.
    assert abs(actual['speech_span'] - fixture['speech_span']) <= 0.10, (
        f"Captured speech span changed: {actual['speech_span']:.3f}s "
        f"vs fixture {fixture['speech_span']:.3f}s"
    )
    ratio = actual['speech_rms'] / fixture['speech_rms']
    assert 0.75 <= ratio <= 1.30, f'Captured signal energy changed: RMS ratio {ratio:.3f}'
    assert actual['duration'] <= 4.5, f"Unexpected recording length: {actual['duration']:.3f}s"
    return ratio
