# DUEL POV sound credits

The game serves six mono, 32 kHz, 16-bit PCM WAV files from `public/sounds/`.
Each source below was published on Freesound under
[CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/).
The source pages provide the authors' descriptions and license notices.
Credits are included to preserve provenance.

## Sources

| Game file | Creator and recording | Edits |
| --- | --- | --- |
| `pistol.wav` | serøutōnin//deprivəd, [A Glock handgun being shot 3x](https://freesound.org/people/ser%C3%B8ut%C5%8Dnin--depriv%C9%99d/sounds/855652/) | The creator layered several real firearm recordings with mechanical Foley. We isolated the first shot, softened the high frequencies, and shortened the tail. |
| `carbine.wav` | qubodup, [machine_gun_shot_1.flac](https://freesound.org/people/qubodup/sounds/67585/) | A single recorded shot extracted by the uploader from US government footage. We shortened the decay for rapid fire. Teammate shots use a quieter, low-pass filtered version. |
| `heavy.wav` | moosegravy, [Medium distance shotgun 1.wav](https://freesound.org/people/moosegravy/sounds/431825/) | A field recording with natural reverb. We trimmed the lead-in, lowered the pitch, and emphasized the low midrange. |
| `destroy.wav`, `crush.wav`, `grenade.wav` | qubodup, [Distant Explosion of Propelled Grenade](https://freesound.org/people/qubodup/sounds/162363/), and Kodack, [Deep Explosion](https://freesound.org/people/Kodack/sounds/258195/) | Each is a designed mix of the training-ground blast and Kodack’s recorded and edited low-frequency effect. The drone burst is short and bright. The robot impact has a lower pitch. The grenade has the longest decay and strongest bass. |

These edits use the public high-quality MP3 previews of the CC0 sounds.
Each clip was downmixed to mono, filtered, faded, and level-matched before WAV export.
The clips are packaged with the game. Playback never contacts Freesound.

## Playback

The first input gesture unlocks Web Audio and starts loading the six clips.
`audio.play()` accepts `fire` or `pistol`, `carbine`, `heavy`, `allyFire`,
`destroy`, `crush`, and `grenade`. Playback speed and gain vary slightly
between shots. Short synthesized accents distinguish each explosion.
The reload sequence, hit marker, damage and interface sounds are synthesized.
If a clip is missing or still decoding, Web Audio generates an immediate
replacement for that event.

Local shots, teammate shots, enemy destruction and grenade bursts each have
their own rate limit. The mix goes through a shared compressor and then the
player’s volume control. Setting the volume to zero also stops scheduling cues.
