import demoXml from './aegean-morning.musicxml?raw'
import { parseMusicXML } from './import.js'

export { importScore, parseMusicXML } from './import.js'
export { transposeMusicXML, fifthsAfterShift, keyNameForFifths, scoreBaseKey } from './transpose.js'
export { ScoreView } from './view.js'
export const demoScore = parseMusicXML(demoXml, 'Aegean Morning')
export { demoXml }

