import { describe, expect, it } from 'vitest'
import {
  canvasSize, clampZoom, FITTED, MAX_CANVAS_PIXELS, moveBy, swipeStep, zoomAt, ZOOM_STEP,
} from '@/components/books/gestures'

const frame = { width: 360, height: 500 }

describe('swipes', () => {
  it('needs 50 pixels', () => {
    expect(swipeStep(49, 0)).toBe(0)
    expect(swipeStep(-49, 0)).toBe(0)
    expect(swipeStep(50, 0)).toBe(1)
    expect(swipeStep(-50, 0)).toBe(-1)
  })

  it('is not a swipe when the movement is more high than wide', () => {
    expect(swipeStep(60, 61)).toBe(0)
    expect(swipeStep(-60, -60)).toBe(0)
    expect(swipeStep(60, -59)).toBe(1)
  })

  it('opens the next page from left to right, the previous one from right to left', () => {
    expect(swipeStep(200, 10)).toBe(1)
    expect(swipeStep(-200, 10)).toBe(-1)
  })
})

describe('zoom', () => {
  it('stays between 1 and 4, with two fingers and with the buttons', () => {
    expect(clampZoom(0.2)).toBe(1)
    expect(clampZoom(1.000001)).toBe(1)
    expect(clampZoom(9)).toBe(4)
    let view = FITTED
    for (let i = 0; i < 9; i++) view = zoomAt(view, view.zoom * ZOOM_STEP, 180, 250, frame)
    expect(view.zoom).toBe(4)
    for (let i = 0; i < 9; i++) view = zoomAt(view, view.zoom / ZOOM_STEP, 180, 250, frame)
    expect(view).toEqual(FITTED)
  })

  it('keeps the point under the fingers', () => {
    const view = zoomAt(FITTED, 2, 100, 200, frame)
    expect(view).toEqual({ zoom: 2, x: -100, y: -200 })
    expect((100 - view.x) / view.zoom).toBe(100)
  })
})

describe('moving', () => {
  const zoomed = { zoom: 2, x: -100, y: -100 }

  it('stops at the edges of the page', () => {
    expect(moveBy(zoomed, 500, 500, frame).view).toEqual({ zoom: 2, x: 0, y: 0 })
    expect(moveBy(zoomed, -900, -900, frame).view).toEqual({ zoom: 2, x: -360, y: -500 })
  })

  it('does not move a page that is not zoomed', () => {
    expect(moveBy(FITTED, 40, -40, frame).view).toEqual(FITTED)
  })

  it('says how much of an up or down movement was left over', () => {
    expect(moveBy(zoomed, 0, 130, frame).restY).toBe(30)
    expect(moveBy(zoomed, 0, -430, frame).restY).toBe(-30)
    expect(moveBy(zoomed, 0, 10, frame).restY).toBe(0)
  })
})

describe('the size of the canvas', () => {
  it('has the real pixels of the screen', () => {
    expect(canvasSize(360, 500, 3)).toEqual({ width: 1080, height: 1500 })
  })

  it('never has more than 16 million pixels', () => {
    for (const [width, height, ratio] of [[1440, 2000, 3], [4000, 1000, 2], [360, 9000, 3], [20_000, 10, 1]]) {
      const size = canvasSize(width, height, ratio)
      expect(size.width * size.height).toBeLessThanOrEqual(MAX_CANVAS_PIXELS)
      expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(8192)
      expect(size.height).toBeGreaterThan(0)
    }
    // An A4 page keeps 400 dots per inch: 3307 by 4677 pixels, a little less than the limit
    expect(canvasSize(1440, 2036, 3).width).toBeGreaterThan(3300)
  })
})
