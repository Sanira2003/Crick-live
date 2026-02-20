# MongoDB Atlas Setup Guide

## 🗄️ Setting Up MongoDB Atlas (Free Tier)

Follow these steps to get your MongoDB connection string:

### Step 1: Create MongoDB Atlas Account

1. Go to [MongoDB Atlas](https://www.mongodb.com/cloud/atlas/register)
2. Sign up with:
   - Email address
   - OR Google account
   - OR GitHub account
3. Complete the registration

### Step 2: Create a Free Cluster

1. After login, click **"Build a Database"** or **"Create"**
2. Choose **M0 (Free)** tier
3. Select a cloud provider and region:
   - **Provider**: AWS, Google Cloud, or Azure (choose closest to you)
   - **Region**: Choose closest region (e.g., Mumbai for India)
4. **Cluster Name**: Leave default or name it `cricket-cluster`
5. Click **"Create Deployment"** or **"Create Cluster"**

### Step 3: Create Database User

1. You'll see a **"Security Quickstart"** screen
2. **Authentication Method**: Username and Password
3. Create credentials:
   - **Username**: `cricketadmin` (or your choice)
   - **Password**: Click "Autogenerate Secure Password" or create your own
   - **IMPORTANT**: Copy and save the password somewhere safe!
4. Click **"Create Database User"**

### Step 4: Set Network Access

1. On the same screen or go to **"Network Access"** in left sidebar
2. Click **"Add IP Address"**
3. Choose one:
   - **"Add Current IP Address"** (for your current location)
   - **"Allow Access from Anywhere"** (0.0.0.0/0) - easier for development
4. Click **"Confirm"**

### Step 5: Get Connection String

1. Go to **"Database"** in left sidebar
2. Click **"Connect"** button on your cluster
3. Choose **"Connect your application"**
4. **Driver**: Node.js
5. **Version**: 5.5 or later
6. Copy the connection string - it looks like:
   ```
   mongodb+srv://cricketadmin:<password>@cricket-cluster.xxxxx.mongodb.net/?retryWrites=true&w=majority
   ```
7. **Replace** `<password>` with your actual password (from Step 3)
8. **Add database name** after `.net/`:
   ```
   mongodb+srv://cricketadmin:YOUR_PASSWORD@cricket-cluster.xxxxx.mongodb.net/cricket_tournament?retryWrites=true&w=majority
   ```

### Step 6: Update .env.local

1. Open `/home/sanira/Desktop/cricket-next/.env.local`
2. Replace the `MONGODB_URI` line with your connection string:
   ```env
   MONGODB_URI=mongodb+srv://cricketadmin:YOUR_PASSWORD@cricket-cluster.xxxxx.mongodb.net/cricket_tournament?retryWrites=true&w=majority
   ```
3. Save the file

### Step 7: Verify Connection

Run this command to test the connection:

```bash
cd /home/sanira/Desktop/cricket-next
npm run dev
```

Then visit: `http://localhost:3000/api/teams`

You should see:

```json
{ "success": true, "data": [] }
```

---

## 🔐 Security Best Practices

1. **Never commit `.env.local`** to Git (already in .gitignore)
2. **Use strong passwords** for database users
3. **Restrict IP addresses** in production
4. **Rotate credentials** periodically

---

## 🆘 Troubleshooting

### "Authentication failed"

- Check password is correct (no extra spaces)
- Verify username matches

### "Connection timeout"

- Check Network Access allows your IP
- Try "Allow Access from Anywhere" (0.0.0.0/0)

### "Database not found"

- Database will be created automatically on first write
- Make sure database name is in connection string

---

## ✅ Once Complete

After you've updated `.env.local` with your MongoDB connection string, let me know and I'll:

1. Start the Next.js dev server
2. Test the API endpoints
3. Begin migrating components
4. Implement new features

---

## 📝 Quick Reference

**MongoDB Atlas Dashboard**: https://cloud.mongodb.com/
**Database Name**: `cricket_tournament`
**Collections** (will be auto-created):

- `teams`
- `matches`
- `draftmatches`

---

Ready to continue? Just paste your MongoDB connection string and I'll update the `.env.local` file! 🚀
