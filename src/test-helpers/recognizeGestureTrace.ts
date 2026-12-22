import type MultiGesture from '../components/MultiGesture'

/**
 * Returns the sequence that a MultiGesture recognizes from a gesture trace as the Debug Log records it: space-separated
 * `ms:x,y` points measured from touchstart. The recognizer measures the first swipe from the first point, as it does
 * from where the finger lands.
 */
const recognizeGestureTrace = (multiGesture: MultiGesture, trace: string): string => {
  const [start, ...points] = trace.split(' ').map(point => {
    const [x, y] = point.split(':')[1].split(',').map(Number)
    return { x, y }
  })
  multiGesture.reset()
  multiGesture.clientStart = start
  multiGesture.currentStart = start
  points.forEach(point => multiGesture.swipe(point, {} as Parameters<MultiGesture['swipe']>[1]))
  const sequence = multiGesture.sequence
  multiGesture.reset()
  return sequence
}

export default recognizeGestureTrace
