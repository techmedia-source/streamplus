## supabase rules (StreamPlus)

- Notifications are sent only by the owner's Edge Function `send-push` (source delivered to the owner, not in this repo), called by a Database Webhook on `alerts` (insert, and update when `push_retries` grows) with `x-webhook-secret`. The app holds only `VAPID_PUBLIC_KEY` (`getPushPublicKey`) and never sends a push. Why: the private key and the webhook secret live only in Supabase.
- This project cannot create Supabase Edge Functions from here (writes under `supabase/functions/` are blocked): one the owner needs is delivered as a file with deploy instructions. Why: platform limit.
- Preview files of a deleted organization are removed by `send-push`, called by a Database Webhook on `organizations` (delete). Why: the database cannot delete stored files.
- Members may update only `organizations.name` (column grant); every other organization field is written by its SECURITY DEFINER function. Why: suspension and deletion must not be editable.
- The Agent's first registration goes through the owner's Edge Function `register-agent` (source delivered to the owner, deployed with `--no-verify-jwt`), which only forwards to the database function `register_agent`. Why: Edge Functions cannot be created from this project, and the Agent never holds a project key.
