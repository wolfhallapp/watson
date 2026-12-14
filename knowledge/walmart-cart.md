# Adding to a Walmart cart safely

Written 2026-12-14 after a mistake on 12/13. While building Katana's Christmas cart, the Oracle clicked the first
"Add to cart" button on a Walmart product page. That button belonged to a "customers also viewed" carousel, so a $34
body mist and a $25 oil went into the cart instead of the items on her list.

## The rules
1. **Add by item id only.** Every Walmart product has a number at the end of its link (`walmart.com/ip/<name>/<id>`).
   Open `https://www.walmart.com/ip/<id>` and make sure the page you land on is that same id (Walmart sometimes
   redirects to a different size or color).
2. **Only the buy-box button.** The right "Add to cart" sits next to the product's own price, size and color picker,
   near the top. Never press an "Add" or "Add to cart" inside a carousel, "Similar items", "Customers also viewed",
   "Sponsored" or "Frequently bought together" row. If there is more than one possible button and none is clearly the
   buy box, stop and look instead of guessing.
3. **Pick the size and color first** if the page asks, then check the chosen size and color are shown before adding.
4. **Read the whole cart after adding.** For every line, check: name, size, color, quantity, seller, shipping fee and
   arrival date. Anything in the cart that isn't on the list gets flagged (and removed, with Horace's OK, since
   removing is a delete).
5. **Flag third-party sellers.** "Sold and shipped by Walmart.com" is the normal case. A different seller is fine only
   if shipping is free and it arrives in time; call out any line that charges shipping or arrives after the date we need.
6. **Never check out or pay.** Horace logs in and checks out himself. Never press "Check out", "Continue to checkout",
   "Place order", "Buy now" or anything that pays.
7. Show Horace the checked cart (names, prices, sellers, arrival dates, total) before he checks out.

## The helper (`scripts/walmart-cart.mjs`, logic in `server/walmart-cart.js`)
It drives a Chrome that's already open with remote debugging (the Architect's shared browser on port 9333; set
`WALMART_CDP` for another port) and signed in to Walmart by Horace.
- `node scripts/walmart-cart.mjs add <itemId or link> [qty]`: opens that item, confirms the page is that id, presses
  only the buy-box Add to cart (carousel, sponsored and other-product buttons are filtered out; it refuses if it
  can't tell which button is the buy box), and never a checkout button.
- `node scripts/walmart-cart.mjs cart`: reads every cart line (item id, name, seller, shipping, price, quantity, arrival).
- `node scripts/walmart-cart.mjs check list.json`: reads the cart and checks it against the list. The list is
  `[{ "itemId": "123456789", "name": "Crocs Classic Clog", "size": "Size 4", "color": "Black", "qty": 1,
  "arriveBy": "2026-12-20", "maxShipping": 0 }]`. It prints `ok` and the problems in plain words: items not on the list,
  missing items, wrong size/color/quantity, third-party sellers, shipping fees and late arrivals.

**When using Claude in Chrome instead** (no helper there), follow the same rules by hand: find the button by its place
in the buy box (not "the first Add to cart"), then open the cart and read every line before telling Horace it's ready.

Walmart changes its page often. The helper refuses rather than guesses when the page looks different; if it stops,
check the page by eye and add the item by hand in the buy box.
