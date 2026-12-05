// A tiny subset of MongoDB's query language, so the JSON store and the
// Mongo store accept the same query objects.
// Supported: equality, $lte, $gte, $in, $ne, $regex (+ $options), top-level $or.

function matchCondition(value, cond) {
  const isOperatorObject =
    cond !== null && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof RegExp);

  if (!isOperatorObject) {
    // Mongo matches arrays if any element equals the value.
    if (Array.isArray(value)) return value.includes(cond);
    return value === cond;
  }

  return Object.entries(cond).every(([op, arg]) => {
    switch (op) {
      case '$lte':
        return value !== null && value !== undefined && value <= arg;
      case '$gte':
        return value !== null && value !== undefined && value >= arg;
      case '$in':
        return arg.includes(value);
      case '$ne':
        return value !== arg;
      case '$regex': {
        const re = new RegExp(arg, cond.$options || '');
        if (Array.isArray(value)) return value.some((v) => typeof v === 'string' && re.test(v));
        return typeof value === 'string' && re.test(value);
      }
      case '$options':
        return true; // read together with $regex
      default:
        throw new Error(`Unsupported query operator: ${op}`);
    }
  });
}

export function matches(doc, query = {}) {
  return Object.entries(query).every(([key, cond]) => {
    if (key === '$or') return cond.some((sub) => matches(doc, sub));
    return matchCondition(doc[key], cond);
  });
}

export function sortDocs(docs, sort) {
  if (!sort) return docs;
  const [[field, dir]] = Object.entries(sort);
  return [...docs].sort((a, b) => {
    const av = a[field] ?? '';
    const bv = b[field] ?? '';
    if (av < bv) return -1 * dir;
    if (av > bv) return 1 * dir;
    return 0;
  });
}
