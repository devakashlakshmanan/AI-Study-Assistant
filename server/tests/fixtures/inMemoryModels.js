const mongoose = require('mongoose');

function matchesQuery(doc, query = {}) {
  for (const [key, value] of Object.entries(query)) {
    const docVal = doc[key];
    if (value instanceof RegExp) {
      if (!value.test(String(docVal ?? ''))) return false;
    } else if (value && typeof value === 'object' && value.$in) {
      if (!value.$in.map(String).includes(String(docVal))) return false;
    } else if (String(docVal) !== String(value)) {
      return false;
    }
  }
  return true;
}

function makeQueryChain(items) {
  let result = [...items];
  const chain = {
    sort(sortSpec) {
      const entries = Object.entries(sortSpec || {});
      result.sort((a, b) => {
        for (const [field, dir] of entries) {
          const av = a[field] instanceof Date ? a[field].getTime() : a[field];
          const bv = b[field] instanceof Date ? b[field].getTime() : b[field];
          if (av < bv) return dir >= 0 ? -1 : 1;
          if (av > bv) return dir >= 0 ? 1 : -1;
        }
        return 0;
      });
      return chain;
    },
    then(resolve, reject) {
      return Promise.resolve(result).then(resolve, reject);
    },
  };
  return chain;
}

function createInMemoryCollection() {
  const store = new Map();

  class Model {
    constructor(data) {
      const now = new Date();
      Object.assign(this, {
        _id: data._id || new mongoose.Types.ObjectId(),
        createdAt: data.createdAt || now,
        updatedAt: data.updatedAt || now,
        ...data,
      });
    }

    async save() {
      this.updatedAt = new Date();
      store.set(String(this._id), this);
      return this;
    }

    static find(query = {}) {
      const matched = Array.from(store.values()).filter((doc) => matchesQuery(doc, query));
      return makeQueryChain(matched);
    }

    static async findById(id) {
      return store.get(String(id)) || null;
    }

    static async findOne(query = {}) {
      return Array.from(store.values()).find((doc) => matchesQuery(doc, query)) || null;
    }

    static async insertMany(docs) {
      const inserted = docs.map((d) => new Model(d));
      for (const doc of inserted) {
        store.set(String(doc._id), doc);
      }
      return inserted;
    }

    static async deleteMany(query = {}) {
      let deletedCount = 0;
      for (const [id, doc] of store.entries()) {
        if (matchesQuery(doc, query)) {
          store.delete(id);
          deletedCount += 1;
        }
      }
      return { deletedCount };
    }

    static async deleteOne(query = {}) {
      for (const [id, doc] of store.entries()) {
        if (matchesQuery(doc, query)) {
          store.delete(id);
          return { deletedCount: 1 };
        }
      }
      return { deletedCount: 0 };
    }
  }

  return Model;
}

module.exports = {
  createInMemoryCollection,
};
