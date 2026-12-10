import { ObjectId } from "mongodb";

type Document = Record<string, any>;
type Query = Record<string, any>;

const getValue = (document: Document, key: string) => key.split(".").reduce((value: any, part) => value?.[part], document);

const sameValue = (left: any, right: any) => {
  if (left == null && right == null) return true;
  if (left instanceof ObjectId || right instanceof ObjectId) {
    return String(left) === String(right);
  }
  if (left && right && typeof left === "object" && typeof right === "object") {
    return JSON.stringify(left) === JSON.stringify(right);
  }
  return left === right;
};

const matchesObject = (value: any, condition: any) => value && typeof value === "object"
  && Object.entries(condition).every(([key, expected]) => sameValue(value[key], expected));

const matchesValue = (value: any, condition: any): boolean => {
  if (Array.isArray(value) && !Array.isArray(condition) && !(condition && typeof condition === "object" && "$elemMatch" in condition)) return value.some(item => matchesValue(item, condition));
  if (condition instanceof RegExp) return condition.test(String(value || ""));
  if (!condition || typeof condition !== "object" || condition instanceof ObjectId || condition instanceof Date) {
    return sameValue(value, condition);
  }
  if ("$exists" in condition && (value !== undefined) !== condition.$exists) return false;
  if ("$ne" in condition && sameValue(value, condition.$ne)) return false;
  if ("$in" in condition && !condition.$in.some((item: any) => sameValue(value, item))) return false;
  if ("$nin" in condition && condition.$nin.some((item: any) => sameValue(value, item))) return false;
  if ("$gte" in condition && !(value >= condition.$gte)) return false;
  if ("$gt" in condition && !(value > condition.$gt)) return false;
  if ("$lte" in condition && !(value <= condition.$lte)) return false;
  if ("$lt" in condition && !(value < condition.$lt)) return false;
  if ("$elemMatch" in condition && (!Array.isArray(value) || !value.some((item: any) => matchesObject(item, condition.$elemMatch)))) return false;
  if ("$regex" in condition) {
    const flags = String(condition.$options || "");
    const regex = new RegExp(String(condition.$regex), flags);
    if (!regex.test(String(value || ""))) return false;
  }
  return true;
};

const matchesQuery = (document: Document, query: Query = {}): boolean =>
  Object.entries(query).every(([key, condition]) => {
    if (key === "$and") return Array.isArray(condition) && condition.every((item: Query) => matchesQuery(document, item));
    if (key === "$or") return Array.isArray(condition) && condition.some((item: Query) => matchesQuery(document, item));
    return matchesValue(getValue(document, key), condition);
  });

const applyUpdate = (document: Document, update: Document, inserting = false) => {
  if (update.$set) Object.assign(document, update.$set);
  if (update.$inc) {
    Object.entries(update.$inc).forEach(([key, value]) => {
      document[key] = Number(document[key] || 0) + Number(value || 0);
    });
  }
  if (update.$unset) Object.keys(update.$unset).forEach((key) => delete document[key]);
  if (inserting && update.$setOnInsert) Object.assign(document, update.$setOnInsert);
  if (update.$push) {
    Object.entries(update.$push).forEach(([key, value]) => {
      document[key] = Array.isArray(document[key]) ? document[key] : [];
      document[key].push(value);
    });
  }
  if (update.$addToSet) {
    Object.entries(update.$addToSet).forEach(([key, value]) => {
      document[key] = Array.isArray(document[key]) ? document[key] : [];
      if (!document[key].some((item: any) => sameValue(item, value))) document[key].push(value);
    });
  }
  if (update.$pull) {
    Object.entries(update.$pull).forEach(([key, value]) => {
      document[key] = Array.isArray(document[key]) ? document[key].filter((item: any) => !(value && typeof value === "object" ? matchesObject(item, value) : sameValue(item, value))) : [];
    });
  }
};

class MemoryCursor {
  constructor(private documents: Document[]) {}

  sort(sort: Record<string, 1 | -1>) {
    const [[key, direction]] = Object.entries(sort);
    this.documents = [...this.documents].sort((a, b) => {
      const left = getValue(a, key);
      const right = getValue(b, key);
      const result = left > right ? 1 : left < right ? -1 : 0;
      return direction === -1 ? -result : result;
    });
    return this;
  }

  limit(count: number) {
    this.documents = this.documents.slice(0, count);
    return this;
  }

  skip(count: number) {
    this.documents = this.documents.slice(count);
    return this;
  }

  project(projection: Record<string, number>) {
    this.documents = this.documents.map(document => Object.fromEntries(Object.entries(document).filter(([key]) => key === "_id" || projection[key] === 1)));
    return this;
  }

  async toArray() {
    return this.documents.map((document) => ({ ...document }));
  }
}

export class MemoryCollection {
  private documents: Document[] = [];

  constructor(seed: Document[] = []) {
    this.documents = seed.map((document) => ({ _id: document._id || new ObjectId(), ...document }));
  }

  find(query: Query = {}) {
    return new MemoryCursor(this.documents.filter((document) => matchesQuery(document, query)));
  }

  async findOne(query: Query | ObjectId) {
    const normalized = query instanceof ObjectId ? { _id: query } : query;
    const found = this.documents.find((document) => matchesQuery(document, normalized));
    return found ? { ...found } : null;
  }

  async insertOne(document: Document) {
    const inserted = { _id: document._id || new ObjectId(), ...document };
    if (this.documents.some(d => sameValue(d._id, inserted._id))) throw Object.assign(new Error("Duplicate _id"), { code: 11000 });
    this.documents.push(inserted);
    return { insertedId: inserted._id };
  }

  async insertMany(documents: Document[]) {
    documents.forEach((document) => {
      this.documents.push({ _id: document._id || new ObjectId(), ...document });
    });
    return { insertedCount: documents.length };
  }

  async updateOne(query: Query, update: Document, options?: { upsert?: boolean }) {
    const found = this.documents.find((document) => matchesQuery(document, query));
    if (found) {
      applyUpdate(found, update);
      return { matchedCount: 1, modifiedCount: 1, upsertedId: null };
    }
    if (options?.upsert) {
      const inserted = { _id: new ObjectId(), ...query };
      applyUpdate(inserted, update, true);
      if (this.documents.some(d => sameValue(d._id, inserted._id))) throw Object.assign(new Error("Duplicate _id"), { code: 11000 });
    this.documents.push(inserted);
      return { matchedCount: 0, modifiedCount: 0, upsertedId: inserted._id };
    }
    return { matchedCount: 0, modifiedCount: 0, upsertedId: null };
  }

  async updateMany(query: Query, update: Document) {
    let modifiedCount = 0;
    this.documents.forEach((document) => {
      if (matchesQuery(document, query)) {
        applyUpdate(document, update);
        modifiedCount += 1;
      }
    });
    return { modifiedCount };
  }

  async deleteOne(query: Query) {
    const index = this.documents.findIndex((document) => matchesQuery(document, query));
    if (index < 0) return { deletedCount: 0 };
    this.documents.splice(index, 1);
    return { deletedCount: 1 };
  }

  async deleteMany(query: Query) {
    const remaining = this.documents.filter((document) => !matchesQuery(document, query));
    const deletedCount = this.documents.length - remaining.length;
    this.documents = remaining;
    return { deletedCount };
  }
  async countDocuments(query: Query = {}) {
    return this.documents.filter((document) => matchesQuery(document, query)).length;
  }

  aggregate(pipeline: Document[]) {
    const match = pipeline.find((stage) => stage.$match)?.$match || {};
    const group = pipeline.find((stage) => stage.$group)?.$group;
    if (group && group._id === null) {
      const documents = this.documents.filter(document => matchesQuery(document, match));
      const totals: Document = { _id: null };
      for (const [key, expression] of Object.entries(group) as Array<[string, any]>) {
        if (key === "_id" || expression?.$sum === undefined) continue;
        totals[key] = documents.reduce((sum, document) => sum + (typeof expression.$sum === "number" ? expression.$sum : Number(document[String(expression.$sum).slice(1)]) || 0), 0);
      }
      return new MemoryCursor(documents.length ? [totals] : []);
    }
    if (typeof group?._id !== "string" || !group._id.startsWith("$")) return new MemoryCursor([]);
    const field = group._id.slice(1);
    const grouped = new Map<string, Document>();
    this.documents.filter((document) => matchesQuery(document, match)).forEach((document) => {
      const rawId = getValue(document, field);
      const key = String(rawId ?? "null");
      const value = grouped.get(key) || { _id: rawId };
      for (const [name, expression] of Object.entries(group) as Array<[string, any]>) {
        if (name === "_id" || expression?.$sum === undefined) continue;
        const increment = typeof expression.$sum === "number"
          ? expression.$sum
          : Number(getValue(document, String(expression.$sum).replace(/^\$/, ""))) || 0;
        value[name] = Number(value[name] || 0) + increment;
      }
      grouped.set(key, value);
    });
    return new MemoryCursor([...grouped.values()]);
  }
}

export const createMemoryCollections = () => ({
  institutionEvidenceCollection: new MemoryCollection(),
  institutionCollection: new MemoryCollection(),
  institutionAdminCollection: new MemoryCollection(),
  institutionApplicationCollection: new MemoryCollection(),
  institutionProgramCollection: new MemoryCollection(),
  institutionStudentApplicationCollection: new MemoryCollection(),
  institutionAnnouncementCollection: new MemoryCollection(),
  institutionAuditCollection: new MemoryCollection(),
  memoryDatabase: true,
  settlementCollection: new MemoryCollection(),
  cvAssetCollection: new MemoryCollection(),
  paymentCollection: new MemoryCollection(),
  marketplaceOrderCollection: new MemoryCollection(),
  orderDisputeCollection: new MemoryCollection(),
  productCollection: new MemoryCollection(),
  userCollection: new MemoryCollection(),
  referralVisitCollection: new MemoryCollection(),
  reportCollection: new MemoryCollection(),
  communityPostCollection: new MemoryCollection(),
  communityLikeCollection: new MemoryCollection(),
  communityCommentCollection: new MemoryCollection(),
  communityFollowCollection: new MemoryCollection(),
  communityPreferenceCollection: new MemoryCollection(),
  communityGuestRateLimitCollection: new MemoryCollection(),
  communityPollVoteCollection: new MemoryCollection(),
  favoriteCollection: new MemoryCollection(),
  reviewCollection: new MemoryCollection(),
  conversationCollection: new MemoryCollection(),
  messageCollection: new MemoryCollection(),
  notificationCollection: new MemoryCollection(),
  pushSubscriptionCollection: new MemoryCollection(),
  nativePushTokenCollection: new MemoryCollection(),
  deviceSessionCollection: new MemoryCollection(),
  onboardingCollection: new MemoryCollection(),
  supportCollection: new MemoryCollection(),
  heroBannerCollection: new MemoryCollection(),
  ambassadorCollection: new MemoryCollection(),
  streamContentCollection: new MemoryCollection(),
  streamPlaybackSessionCollection: new MemoryCollection(),
  streamPostCollection: new MemoryCollection(),
  streamReviewCollection: new MemoryCollection(),
  streamSettingsCollection: new MemoryCollection(),
  jobCollection: new MemoryCollection(),
  jobCompanyCollection: new MemoryCollection(),
  jobSavedCollection: new MemoryCollection(),
  jobApplicationCollection: new MemoryCollection(),
  jobProfileCollection: new MemoryCollection(),
  jobAuditCollection: new MemoryCollection(),
  jobBillingCollection: new MemoryCollection(),
  jobPaymentCollection: new MemoryCollection(),
  jobDisputeCollection: new MemoryCollection(),
  transportBookingCollection: new MemoryCollection(),
  transportDriverCollection: new MemoryCollection(),
  transportVehicleCollection: new MemoryCollection(),
  transportTripCollection: new MemoryCollection(),
  transportReceiptCollection: new MemoryCollection(),
  transportNotificationCollection: new MemoryCollection(),
  teacherApplicationCollection: new MemoryCollection(),
  universityCollection: new MemoryCollection(),
  universityProgramCollection: new MemoryCollection(),
  universityClaimCollection: new MemoryCollection(),
  universityApplicationCollection: new MemoryCollection(),
  universityPaymentCollection: new MemoryCollection(),
  courseCollection: new MemoryCollection(),
  coursePaymentCollection: new MemoryCollection(),
  enrollmentCollection: new MemoryCollection(),
  lessonProgressCollection: new MemoryCollection(),
  quizCollection: new MemoryCollection(),
  quizSubmissionCollection: new MemoryCollection(),
  certificateCollection: new MemoryCollection(),
  careRouteHospitalCollection: new MemoryCollection(),
  careRouteRequestCollection: new MemoryCollection(),
  careRouteStaffCollection: new MemoryCollection(),
});
