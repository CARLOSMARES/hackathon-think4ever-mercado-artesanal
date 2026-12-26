const euros = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const integers = new Intl.NumberFormat('es-ES');
const dates = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
const dateTimes = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

export const formatEuros = (amount) => euros.format(Number(amount));
export const formatNumber = (value) => integers.format(Number(value));
export const formatDate = (value) => dates.format(new Date(value));
export const formatDateTime = (value) => dateTimes.format(new Date(value));
export const plural = (count, one, many) => `${formatNumber(count)} ${Number(count) === 1 ? one : many}`;