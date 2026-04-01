require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY); // Payment Integration

const app = express();
app.use(cors());
app.use(express.json());

// DBaaS Connection (Connects to your managed PostgreSQL)
const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false } // Required for many managed DBs
});

// ==========================================
// FEATURE: PRODUCT CATALOG
// ==========================================
app.get('/api/products', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM products');
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error fetching products' });
    }
});

app.get('/api/products/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const result = await pool.query('SELECT * FROM products WHERE id = $1', [id]);
        if (result.rows.length === 0) return res.status(404).json({ error: 'Product not found' });
        res.json(result.rows[0]);
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// ==========================================
// FEATURE: SHOPPING CART & PAYMENT INTEGRATION
// ==========================================
// In a real app, you'd store cart sessions in Redis or the DB. 
// Here, we take the cart from the client and generate a Stripe checkout session.
app.post('/api/checkout', async (req, res) => {
    const { items } = req.body; // Array of product IDs and quantities

    try {
        // 1. Validate items and calculate total from DB to prevent client-side spoofing
        let totalAmount = 0;
        const lineItems = [];

        for (let item of items) {
            const product = await pool.query('SELECT * FROM products WHERE id = $1', [item.productId]);
            if (product.rows.length > 0) {
                const price = parseFloat(product.rows[0].price);
                totalAmount += price * item.quantity;
                
                lineItems.push({
                    price_data: {
                        currency: 'usd',
                        product_data: { name: product.rows[0].name },
                        unit_amount: Math.round(price * 100), // Stripe uses cents
                    },
                    quantity: item.quantity,
                });
            }
        }

        // 2. Create Stripe Checkout Session
        const session = await stripe.checkout.sessions.create({
            payment_method_types: ['card'],
            line_items: lineItems,
            mode: 'payment',
            success_url: `${process.env.CLIENT_URL}/success?session_id={CHECKOUT_SESSION_ID}`,
            cancel_url: `${process.env.CLIENT_URL}/cart`,
        });

        res.json({ url: session.url, sessionId: session.id });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Payment initialization failed' });
    }
});

// ==========================================
// FEATURE: ORDER TRACKING (Simplified)
// ==========================================
app.get('/api/orders/:userId', async (req, res) => {
    try {
        const { userId } = req.params;
        const result = await pool.query('SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC', [userId]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch orders' });
    }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`ShopSphere Backend running on port ${PORT}`));