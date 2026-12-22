// A swipe begins inside the dedicated pad and may continue outside its
// bounds. Split long turns so a mouse stays on screen, like a player's thumb.
export async function swipeAim(page,dx,dy) {
  const pad = page.locator('#lookPad')
  await pad.waitFor({timeout:5000})
  const b = await pad.boundingBox()
  const x = b.x + b.width/2, y = b.y + b.height/2
  const {width,height} = page.viewportSize()
  const sx = dx/2.4, sy = dy/2.4
  const turns = Math.ceil(Math.max(1,Math.abs(sx)/(sx < 0 ? x-5 : width-x-5),Math.abs(sy)/(sy < 0 ? y-5 : height-y-5)))
  for (let i=0;i<turns;i++) {
    await page.mouse.move(x,y)
    await page.mouse.down()
    await page.mouse.move(x+sx/turns,y+sy/turns,{steps:3})
    await page.mouse.up()
  }
}
