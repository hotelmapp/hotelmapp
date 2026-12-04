const guestImages = [
  {
    match: /停車|車位|停哪|parking|\bpark(?: my| the| a)? car\b|駐車|주차/iu,
    file: "/guest-images/parking-map.png",
    label: "停車場地圖 / Parking map",
    caption: "配合停車場在青海路全國電子逢甲店隔壁。 / Partner parking is next to All Nation Electronics Fengjia on Qinghai Road."
  },
  {
    match: /早餐|早午餐|breakfast|brunch|朝食|조식/iu,
    file: "/guest-images/breakfast-menu.webp",
    label: "早餐菜單 / Breakfast menu"
  }
];

export function renderGuestImages(container, message, { keepOnUnmatched = false } = {}) {
  if (!container) return;
  const matches = guestImages.filter(image => image.match.test(message));
  if (!matches.length && keepOnUnmatched) return;

  const document = container.ownerDocument;
  const links = matches.map(({ file, label, caption }) => {
    const link = document.createElement("a");
    link.href = file;
    link.target = "_blank";
    link.rel = "noopener";
    const image = document.createElement("img");
    image.src = file;
    image.alt = label;
    link.append(image, document.createTextNode(label));
    if (!caption) return link;
    const card = document.createElement("div");
    const note = document.createElement("small");
    note.textContent = caption;
    card.append(link, note);
    return card;
  });
  container.replaceChildren(...links);
  container.hidden = links.length === 0;
}
