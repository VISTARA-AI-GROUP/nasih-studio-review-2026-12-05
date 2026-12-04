`voice.wav` is synthetic English speech generated locally with FFmpeg's Flite
filter, not a recording of a person:

```sh
ffmpeg -f lavfi -i "flite=text='I need a bicycle repair service near my home':voice=slt" -ar 16000 -ac 1 voice.wav
```

The browser regression plays it into a MediaStream, records WebM, and checks the
app's PCM WAV upload. It does not access a physical microphone or call a paid API.

`speech.mp3` is a 120 ms mono test tone generated with FFmpeg at 24 kHz and
48 kbit/s. It validates MP3 framing and HTTP delivery, not a NASIH voice audition.
