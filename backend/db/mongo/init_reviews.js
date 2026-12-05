// ============================================================================
// FrontRow MongoDB Setup & Demo Script (Collection: `reviews`)
// Run with: mongosh mongodb://localhost:27017/frontrow db/mongo/init_reviews.js
// ============================================================================

// Create indexes for fast event review reads and one-review-per-user enforcement
db.reviews.createIndex({ eventId: 1, createdAt: -1 }, { name: 'ix_reviews_event_date' });
db.reviews.createIndex({ eventId: 1, userId: 1 }, { unique: true, name: 'ux_reviews_event_user' });

// Demo CRUD & Aggregation examples (safe read-only queries + reversible demo block)
print('Total reviews in collection:', db.reviews.countDocuments());

print('--- Sample find() sorted newest first for event 91 ---');
printjson(
  db.reviews
    .find({ eventId: 91 }, { ticketCode: 0 })
    .sort({ createdAt: -1 })
    .limit(3)
    .toArray()
);

print('--- Aggregate average & star breakdown for event 91 ---');
printjson(
  db.reviews
    .aggregate([
      { $match: { eventId: 91 } },
      {
        $group: {
          _id: '$rating',
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ])
    .toArray()
);

// Reversible mongosh CRUD demo (insertOne -> find -> updateOne -> deleteOne)
const demoRes = db.reviews.insertOne({
  eventId: 999999,
  userId: 999999,
  userName: 'Demo U.',
  ticketCode: 'FR-DEMO-01',
  rating: 5,
  title: 'Demo mongosh review',
  body: 'Verifying insertOne, find, updateOne and deleteOne for the viva.',
  tags: ['demo'],
  createdAt: new Date(),
});
print('Inserted demo review:', demoRes.insertedId);

db.reviews.updateOne(
  { _id: demoRes.insertedId },
  { $set: { rating: 4, title: 'Updated mongosh review' } }
);
printjson(db.reviews.findOne({ _id: demoRes.insertedId }));

db.reviews.deleteOne({ _id: demoRes.insertedId });
print('Cleaned up demo review.');
