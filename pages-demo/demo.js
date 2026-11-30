const dishes = [
  ["Сырники","Завтраки",150,"syrniki"], ["Овсяная каша с ягодами","Завтраки",120,"oatmeal"],
  ["Пицца Маргарита","Основные блюда",450,"pizza"], ["Паста с томатами","Основные блюда",320,"pasta"],
  ["Куриный суп","Основные блюда",210,"soup"], ["Чай с лимоном","Напитки",80,"tea"],
];
const get = (id) => document.getElementById(id);
const rub = new Intl.NumberFormat("ru-RU", { style:"currency",currency:"RUB",maximumFractionDigits:2 });
const modal = get("checkout");
const form = get("order");
let selected;
let category = "";
const categories = ["", ...new Set(dishes.map((dish) => dish[1]))];
for (const value of categories) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = value || "Все блюда";
  button.setAttribute("aria-pressed", String(value === category));
  button.addEventListener("click", () => {
    category = value;
    for (const sibling of get("categories").children) sibling.setAttribute("aria-pressed", String(sibling === button));
    render();
  });
  get("categories").append(button);
}
function render() {
  const term = get("search").value.trim().toLocaleLowerCase("ru");
  const visible = dishes.filter(([name,group]) => (!category || category===group) && name.toLocaleLowerCase("ru").includes(term));
  get("dishes").replaceChildren(...visible.map(([name,group,price,asset]) => {
    const card = document.createElement("article");
    card.className = "dish-card";
    card.innerHTML = '<div class="dish-card__art-link"><div class="dish-art dish-art--photo"><img loading="lazy" alt=""></div></div><div class="dish-card__content"><div class="dish-card__meta"><span></span></div><h3 class="dish-card__title"></h3><div class="dish-card__bottom"><strong class="dish-card__price"></strong><button class="add-button" type="button">Заказать</button></div></div>';
    card.querySelector("img").src = "./posters/" + asset + ".webp";
    card.querySelector(".dish-card__meta span").textContent=group;
    card.querySelector("h3").textContent=name;
    card.querySelector("strong").textContent=rub.format(price);
    const button=card.querySelector("button");
    button.setAttribute("aria-label","Заказать: "+name);
    button.addEventListener("click",()=>open(name,price));
    return card;
  }));
  get("empty").hidden = visible.length > 0;
}
function open(name,price) {
  selected=price;
  form.reset();
  get("dishTitle").textContent=name;
  get("orderStatus").textContent="";
  get("cancel").classList.add("hidden");
  for (const id of ["quantity","promo","points"]) get(id).disabled=false;
  get("submit").classList.remove("hidden");
  quote();
  modal.showModal();
}
function quote() {
  const base=(Number(get("quantity").value)||0)*selected;
  const promo=get("promo").value.trim().toUpperCase();
  const validCode=!promo||promo==="PRACTICE10";
  const subtotal=base*(promo==="PRACTICE10" ? .9 : 1);
  const max=Math.min(50,Math.floor(subtotal/2));
  get("points").max=String(max);
  const spent=Number(get("points").value);
  const error=!validCode?"Такого демо-промокода нет.":spent>max?"Можно списать не больше "+max+" баллов.":"";
  get("validation").textContent=error;
  get("total").textContent=error?"—":rub.format(subtotal-spent);
  return !error&&form.checkValidity();
}
get("search").addEventListener("input",render);
form.addEventListener("input",quote);
form.addEventListener("submit",event=>{
  event.preventDefault();
  if (!quote()) return;
  for (const id of ["quantity","promo","points"]) get(id).disabled=true;
  get("orderStatus").textContent="Демо-заказ оформлен. Оплата имитирована.";
  get("submit").classList.add("hidden");
  get("cancel").classList.remove("hidden");
});
get("cancel").addEventListener("click",()=>{
  get("orderStatus").textContent="Демо-заказ отменён. Если применялись баллы или промокод, они снова доступны.";
  get("cancel").classList.add("hidden");
});
get("close").addEventListener("click",()=>modal.close());
render();