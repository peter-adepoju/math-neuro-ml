---
title: "Privacy"
summary: "The course keeps no database. What the site stores in your own Google Drive, who can see it, and how to remove it."
---

You can read every lesson without an account. This page applies only if you sign in.

## There is no course database

The course website is a set of static files. It has no server of its own and no database. Everything the site keeps for you is a **file in your own Google Drive**, which you own and can read, copy or delete at any time:

- A folder called **MAMBA notebook**, created the first time you sign in.
- **MAMBA progress.json** in that folder: the lessons you have marked as complete, and your self-check answers — whether your first and most recent answers were correct, how many attempts you made, and when.
- One **Google Doc and one Word file per notebook page**, if you switch on the Drive copy in your notebook.

Your name and email address are not stored anywhere by the course. The site reads them from Google each time you sign in, to show who is signed in and to label the file it makes for you.

## Signing in

Sign-in is with Google, using the same account you use for Colab. The course never sees or handles a password: Google does the sign-in and hands the site a key that lasts about an hour.

The site asks Google for the narrowest useful permission, called `drive.file`. It lets the site see **only the files it created for you** — the MAMBA folder and its contents. It cannot list, read or change anything else in your Drive, and it cannot see your Drive at all when you are not using the site.

## Who can see it

By default, nobody but you. The files are in your Drive, under your Google account.

Your tutor sees your progress only if you press **Send my progress to my tutor** on the *My progress and scores* page. That shares one file — MAMBA progress.json — with the course tutor's Google account, giving them read and write access to that single file so they can record marks in it. Nothing else in your Drive is shared. You can stop sharing from the same page, or from Drive itself, whenever you like.

Other learners are never given access to your files, and the course has no way to read them unless you share them.

A tutor who marks your work keeps their own record of the marks they entered, in their own Drive. That is the copy the course treats as authoritative, since a file in your Drive is one you are able to edit.

## Where it is kept

In Google Drive, under your own Google account, subject to [Google's privacy policy](https://policies.google.com/privacy). The website itself is hosted by GitHub Pages, and some of its scripts and fonts are delivered by the jsDelivr and Google Fonts networks. Like most web hosts, these services may keep short-lived technical logs, such as IP addresses, to run and protect their systems. None of them receives your course records.

The site uses your browser's local storage to remember who is signed in, to keep a working copy of your notebook and progress so it still works offline, and — if you are not signed in — to remember the lessons you have marked as complete on that device. It does not use advertising or tracking cookies.

Opening a notebook in Google Colab takes you to Google's service, which has its own privacy policy, linked above.

## Removing your data

You do not need to ask anyone. Open Google Drive, delete the **MAMBA notebook** folder, and empty your bin: the record is gone, because there is no other copy. To withdraw a tutor's access without deleting anything, use **Stop sharing with my tutor** on the *My progress and scores* page.

To have the tutor's own record of your marks deleted as well, email the course creator, Peter Adepoju, at [petera@aims.ac.za](mailto:petera@aims.ac.za).

You can also remove the site's access to your Drive entirely from your [Google account permissions](https://myaccount.google.com/permissions). The files stay; the site simply cannot reach them again until you sign in anew.

## Changes

If this policy changes, the new version will be posted on this page.
