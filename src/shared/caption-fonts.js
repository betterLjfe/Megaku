const groups = {
  'Tiếng Nhật': [
    'Meiryo', 'Meiryo UI', 'Yu Gothic', 'Yu Gothic UI', 'Yu Mincho',
    'BIZ UDGothic', 'BIZ UDPGothic', 'BIZ UDMincho Medium', 'UD Digi Kyokasho N',
    'MS Gothic', 'MS PGothic', 'MS Mincho', 'MS PMincho'
  ],
  'Không chân': ['Segoe UI', 'Arial', 'Calibri', 'Tahoma', 'Verdana'],
  'Có chân': ['Georgia', 'Times New Roman', 'Cambria'],
  'Đơn cách': ['Consolas', 'Courier New']
};

export function populateCaptionFonts(select) {
  select.replaceChildren(
    new Option('Hệ thống', 'system-ui'), new Option('Sans-serif', 'sans-serif'),
    new Option('Serif', 'serif'), new Option('Monospace', 'monospace')
  );
  for (const [label, fonts] of Object.entries(groups)) {
    const group = document.createElement('optgroup');
    group.label = label;
    for (const font of fonts) {
      const option = new Option(font, font);
      option.style.fontFamily = font;
      group.append(option);
    }
    select.append(group);
  }
}
