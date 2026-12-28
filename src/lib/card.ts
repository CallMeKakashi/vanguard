/** Draws the year's figures to a PNG. Text only: Steam's artwork cannot be read back from a canvas. */
export function saveRecapImage(year: number, lines: string[]) {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1350;
    const c = canvas.getContext('2d')!;
    c.fillStyle = '#15171a';
    c.fillRect(0, 0, 1080, 1350);
    c.fillStyle = '#f2f3f5';
    c.font = '700 88px "Atkinson Hyperlegible Next", sans-serif';
    c.fillText(`${year} in games`, 80, 180);
    c.font = '40px "Atkinson Hyperlegible Next", sans-serif';
    let y = 300;
    for (const line of lines) {
        let row = '';
        for (const word of line.split(' ')) {
            if (row && c.measureText(`${row} ${word}`).width > 920) { c.fillText(row, 80, y); y += 56; row = word; }
            else row = row ? `${row} ${word}` : word;
        }
        c.fillText(row, 80, y);
        y += 96;
    }
    c.fillStyle = '#b4bac4';
    c.fillText('Shelf', 80, 1270);
    const link = document.createElement('a');
    link.href = canvas.toDataURL('image/png');
    link.download = `shelf-${year}.png`;
    link.click();
}
