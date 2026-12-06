# Collective Wellness

> **Track fitness, build mindfulness routines, monitor nutrition and habits, and connect with local wellness communities.**

🚀 **[View Live Demo](https://collective-wellness-zeta.vercel.app)**
---

## 🎯 Overview & Problem Statement

Most people juggle 4–5 disconnected apps to manage their daily health—one for workouts, another for recipes and grocery lists, another for meditation, and separate platforms for local events. 

**Collective Wellness** consolidates these daily routines into a single, cohesive web application. Designed with a focus on clean UI/UX and frictionless daily tracking, it helps users build sustainable habits while staying connected to local wellness communities.

---

## ✨ Key Features

* **Personalized Onboarding:** Customizable onboarding questionnaire that tailors daily routines and recommendations to each user's goals.
* **Fitness & Workout Regimens:** Structured workout tracking and routine management.
* **Nutrition & Smart Grocery Lists:** Integrated recipe builder that streamlines meal planning and grocery list generation.
* **Mindfulness & Habit Tracking:** Daily habit check-ins and mindfulness resources to support consistency.
* **Local Community Calendar:** Discover and connect with local wellness events and community gatherings.

---


## 📸 Preview
<img width="1731" height="876" alt="Collective Wellness Dashboard" src="https://github.com/user-attachments/assets/c645c470-28e0-40e8-9889-4bc89b63ae57" />


---

## 🛠️ Tech Stack

* **Framework:** [Next.js](https://nextjs.org/) (App Router)
* **Language:** [TypeScript](https://www.typescriptlang.org/) (81% of codebase)
* **Styling:** CSS / Modern Responsive Layout
* **Tooling:** ESLint, npm

---

## 📂 Project Structure

```text
collective-wellness/
├── public/                 # Static assets and icons
├── src/
│   └── app/                # Next.js App Router pages, layouts, and API routes
├── next.config.ts          # Next.js configuration
├── tsconfig.json           # TypeScript compiler configuration
└── package.json            # Dependencies and scripts
```

---

## 🚀 Getting Started Locally

### Prerequisites
* Node.js 18+ and npm

### Installation

1. **Clone the repository**
   ```bash
   git clone [https://github.com/kkollman87/collective-wellness.git](https://github.com/kkollman87/collective-wellness.git)
   cd collective-wellness
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Run the development server**
   ```bash
   npm run dev
   ```

4. Open [http://localhost:3000](http://localhost:3000) in your browser.

### Authentication setup

Copy `.env.example` to `.env.local` and set `DATABASE_URL` and a long random `NEXTAUTH_SECRET`. Run `npm run db:init` to apply the idempotent schema setup. Google sign-in requires a Google OAuth web client with the callback URL `http://localhost:3000/api/auth/google/callback`; set its client ID, secret, and redirect URI in `.env.local`. Add the production callback URL to the Google OAuth client and configure the matching variables in Vercel. Authenticator verification uses time-based codes compatible with Google Authenticator and Microsoft Authenticator.

---

## 🗺️ Roadmap

- [ ] Build out dedicated module views (Fitness, Mindfulness, Habits, Nutrition, Community)
- [ ] Deploy production build to Vercel
- [ ] Add wearable device integrations
- [ ] Add automated end-to-end UI testing

---

## 👤 Author

**Kris Kollman** — Full-Stack Developer & UI/UX Consultant  
* **GitHub:** [@kkollman87](https://github.com/kkollman87)
* **LinkedIn:** [linkedin.com/in/kristopherkollman](https://www.linkedin.com/in/kristopherkollman/)
* **Freelance / Contact:** [kkollman87@gmail.com](mailto:kkollman87@gmail.com)
