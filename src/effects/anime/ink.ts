/** Lines that every face has. Positions are those of the figure's own texture. */
export const drawFace = (ctx: CanvasRenderingContext2D, { mouth = 1 } = {}) => {
  ctx.strokeStyle = ctx.fillStyle = '#f00';
  // The lips meet at 775. What lies right above that looks down and is hardly
  // seen, so the line has to reach up onto the front of the upper lip.
  const high = 764.5 - mouth * 2;
  ctx.beginPath();
  ctx.moveTo(430, 774.5);
  ctx.bezierCurveTo(452, high + 3, 480, high, 512, high);
  ctx.bezierCurveTo(544, high, 572, high + 3, 594, 774.5);
  ctx.quadraticCurveTo(554, 778, 512, 778);
  ctx.quadraticCurveTo(470, 778, 430, 774.5);
  ctx.fill();
  // The nose is one short stroke.
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(516, 675);
  ctx.quadraticCurveTo(512, 684, 505, 687);
  ctx.stroke();
};
