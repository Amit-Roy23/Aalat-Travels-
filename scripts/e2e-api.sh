#!/usr/bin/env bash
# Business-logic smoke test against a running server. Usage: scripts/e2e-api.sh http://localhost:3100 admin@email password
# Google Sheet sync tests run when SHEET_FILE points to the CSV a local test server serves at 127.0.0.1:3199 (server started with SHEET_SYNC_TEST_HOSTS=127.0.0.1:3199).
B=${1:-http://localhost:3100}; E=${2}; P=${3}
J=$(mktemp); A=$(mktemp)
pass=0; fail=0
check(){ if [ "$2" == "$3" ]; then echo "  ✓ $1"; pass=$((pass+1)); else echo "  ✗ $1 (expected $3, got $2)"; fail=$((fail+1)); fi; }
req(){ curl -s -b $J -c $J -H 'content-type: application/json' "$@"; }
code(){ curl -s -o /tmp/_b -w "%{http_code}" -b $J -c $J -H 'content-type: application/json' "$@"; }
jq_(){ python3 -c "import json,sys;d=json.load(sys.stdin);print(eval(sys.argv[1]))" "$1"; }

echo "Auth"
check "wrong password rejected" $(code -d "{\"email\":\"$E\",\"password\":\"nope\"}" $B/api/auth/login) 401
check "login" $(code -d "{\"email\":\"$E\",\"password\":\"$P\"}" $B/api/auth/login) 200
echo "Security"
LKE="lock$(date +%s%N | tail -c 7)@test.aalat"
req -d "{\"name\":\"Lock Test\",\"userId\":\"${LKE%%@*}\",\"email\":\"$LKE\",\"password\":\"Right@12345\",\"role\":\"agent\"}" $B/api/users >/dev/null
for i in 1 2 3 4 5; do curl -s -o /dev/null -H 'content-type: application/json' -H "x-forwarded-for: 10.9.$RANDOM.1" -d "{\"email\":\"$LKE\",\"password\":\"wrong$i\"}" $B/api/auth/login; done
check "account locked after 5 wrong passwords" $(curl -s -o /dev/null -w "%{http_code}" -H 'content-type: application/json' -H "x-forwarded-for: 10.8.0.1" -d "{\"email\":\"$LKE\",\"password\":\"Right@12345\"}" $B/api/auth/login) 429
check "other accounts unaffected" $(code -d "{\"email\":\"$E\",\"password\":\"$P\"}" $B/api/auth/login) 200
check "security headers sent" $(curl -sI $B/login | grep -ci "x-content-type-options: nosniff") 1
check "search engines kept out" $(curl -s $B/robots.txt | grep -c "Disallow: /") 1
echo "Logins: User ID + PIN"
UID1="pin$(date +%s%N | tail -c 7)"
check "user needs a User ID" $(code -d '{"name":"No Id","password":"482913"}' $B/api/users) 400
check "easy PIN refused" $(code -d "{\"name\":\"Pin User\",\"userId\":\"$UID1\",\"password\":\"123456\"}" $B/api/users) 400
check "admin can't have a PIN" $(code -d "{\"name\":\"Pin Admin\",\"userId\":\"${UID1}a\",\"role\":\"admin\",\"password\":\"482913\"}" $B/api/users) 400
PU=$(req -d "{\"name\":\"Pin User\",\"userId\":\"$UID1\",\"password\":\"482913\"}" $B/api/users | jq_ "d['user']['_id']")
check "user created without email" $([ -n "$PU" ] && echo ok) ok
check "User ID must be unique" $(code -d "{\"name\":\"Pin Twin\",\"userId\":\"$UID1\",\"password\":\"583914\"}" $B/api/users) 409
PJ=$(mktemp)
check "sign in with User ID + PIN" $(curl -s -o /dev/null -w "%{http_code}" -c $PJ -H 'content-type: application/json' -d "{\"login\":\"${UID1^^}\",\"password\":\"482913\"}" $B/api/auth/login) 200
check "signed-in user knows their User ID" $(curl -s -b $PJ $B/api/auth/me | jq_ "d['user']['userId']") $UID1
check "PIN user is a sales agent (no admin pages)" $(curl -s -o /dev/null -w "%{http_code}" -b $PJ $B/api/lead-sheets) 403
check "making them admin needs a password" $(code -X PATCH -d '{"role":"admin"}' $B/api/users/$PU) 400
check "admin resets the PIN" $(code -X PATCH -d '{"password":"715206"}' $B/api/users/$PU) 200
check "user changes own PIN" $(curl -s -o /dev/null -w "%{http_code}" -b $PJ -H 'content-type: application/json' -X PATCH -d '{"currentPassword":"715206","password":"860413"}' $B/api/users/$PU) 200
check "wrong current PIN refused" $(curl -s -o /dev/null -w "%{http_code}" -b $PJ -H 'content-type: application/json' -X PATCH -d '{"currentPassword":"000000","password":"960513"}' $B/api/users/$PU) 400
check "old PIN stops working" $(curl -s -o /dev/null -w "%{http_code}" -H 'content-type: application/json' -d "{\"login\":\"$UID1\",\"password\":\"715206\"}" $B/api/auth/login) 401
check "new PIN works" $(curl -s -o /dev/null -w "%{http_code}" -H 'content-type: application/json' -d "{\"login\":\"$UID1\",\"password\":\"860413\"}" $B/api/auth/login) 200
check "User ID can be changed" $(req -X PATCH -d "{\"userId\":\"${UID1}x\"}" $B/api/users/$PU | jq_ "d['user']['userId']") ${UID1}x
check "agent can't change their own User ID" $(curl -s -o /dev/null -w "%{http_code}" -b $PJ -H 'content-type: application/json' -X PATCH -d '{"userId":"boss"}' $B/api/users/$PU) 403
req -X DELETE $B/api/users/$PU >/dev/null
check "setup can't run twice" $(code -d '{"setupKey":"x","companyName":"X","name":"Hacker","userId":"hacker","password":"12345678"}' $B/api/setup) 409


echo "Leads"
PH="98$(shuf -i 10000000-99999999 -n1)"
LID=$(req -d "{\"name\":\"Test Lead\",\"phone\":\"$PH\",\"destination\":\"Goa\",\"source\":\"manual\"}" $B/api/leads | jq_ "d['lead']['_id']")
check "lead created" $([ -n "$LID" ] && echo ok) ok
check "duplicate phone blocked (409)" $(code -d "{\"name\":\"Dup\",\"phone\":\"+91 $PH\"}" $B/api/leads) 409
check "force create allowed" $(code -d "{\"name\":\"Dup\",\"phone\":\"$PH\"}" "$B/api/leads?force=1") 200
check "lead without contact rejected" $(code -d '{"name":"No Contact"}' $B/api/leads) 400
check "status -> converted via PATCH blocked" $(code -X PATCH -d '{"status":"converted"}' $B/api/leads/$LID) 400
check "patch keeps other fields" $(req -X PATCH -d '{"city":"Pune"}' $B/api/leads/$LID | jq_ "d['lead']['destination']+'/'+d['lead']['phone'][-8:]") Goa/${PH: -8}
check "status -> interested" $(req -X PATCH -d '{"status":"interested"}' $B/api/leads/$LID | jq_ "d['lead']['status']") interested
check "note added" $(code -d '{"type":"call","message":"Discussed hotels"}' $B/api/leads/$LID/activities) 200

echo "Follow-ups"
DUE=$(date -u -d '+2 hours' +%Y-%m-%dT%H:%M:%SZ)
FID=$(req -d "{\"title\":\"Call back\",\"type\":\"call\",\"dueAt\":\"$DUE\",\"lead\":\"$LID\"}" $B/api/followups | jq_ "d['followUp']['_id']")
check "lead.nextFollowUpAt synced" $(req $B/api/leads/$LID | jq_ "bool(d['lead'].get('nextFollowUpAt'))") True
check "complete follow-up + set status" $(code -X PATCH -d '{"status":"completed","outcome":"Done","leadStatus":"follow_up"}' $B/api/followups/$FID) 200
check "nextFollowUpAt cleared" $(req $B/api/leads/$LID | jq_ "bool(d['lead'].get('nextFollowUpAt'))") False
check "lead status updated from follow-up" $(req $B/api/leads/$LID | jq_ "d['lead']['status']") follow_up
check "follow-up without target rejected" $(code -d "{\"title\":\"x x\",\"dueAt\":\"$DUE\"}" $B/api/followups) 400

echo "Convert & invoice"
CID=$(req -d '{}' $B/api/leads/$LID/convert | jq_ "d['customerId']")
check "converted" $(req $B/api/leads/$LID | jq_ "d['lead']['status']") converted
TODAY=$(date +%Y-%m-%d); NEXT=$(date -d '+7 days' +%Y-%m-%d); PAST=$(date -d '-3 days' +%Y-%m-%d)
check "due before issue rejected" $(code -d "{\"customer\":\"$CID\",\"issueDate\":\"$TODAY\",\"dueDate\":\"$PAST\",\"items\":[{\"description\":\"Pkg\",\"quantity\":2,\"rate\":10000}]}" $B/api/invoices) 400
INV=$(req -d "{\"customer\":\"$CID\",\"issueDate\":\"$TODAY\",\"dueDate\":\"$NEXT\",\"items\":[{\"description\":\"Goa pkg\",\"quantity\":2,\"rate\":14999},{\"description\":\"Transfers\",\"quantity\":1,\"rate\":2500}],\"discount\":1000,\"taxRate\":5}" $B/api/invoices)
IID=$(echo "$INV" | jq_ "d['invoice']['_id']")
check "invoice total = (29998+2500-1000)*1.05 = 33072.9" $(echo "$INV" | jq_ "d['invoice']['total']") 33072.9
check "invoice number is plain sequence" $(echo "$INV" | jq_ "d['invoice']['number'].isdigit()") True
N1=$(echo "$INV" | jq_ "int(d['invoice']['number'])")
check "tour end before start rejected" $(code -d "{\"customer\":\"$CID\",\"issueDate\":\"$TODAY\",\"dueDate\":\"$NEXT\",\"tour\":{\"name\":\"X\",\"startDate\":\"$NEXT\",\"endDate\":\"$TODAY\"},\"items\":[{\"description\":\"Pkg\",\"quantity\":1,\"rate\":100}]}" $B/api/invoices) 400
INV2=$(req -d "{\"customer\":\"$CID\",\"issueDate\":\"$TODAY\",\"dueDate\":\"$NEXT\",\"state\":\"draft\",\"taxType\":\"igst\",\"tour\":{\"name\":\"Goa Beach Escape\",\"duration\":\"4N/5D\",\"adults\":2,\"rooms\":1,\"startDate\":\"$NEXT\",\"endDate\":\"$NEXT\",\"foodPlan\":\"CP (Breakfast)\"},\"items\":[{\"description\":\"Pkg\",\"quantity\":1,\"rate\":100}]}" $B/api/invoices)
check "next number = previous + 1" $(echo "$INV2" | jq_ "int(d['invoice']['number'])") $((N1+1))
check "tour details + IGST saved" $(echo "$INV2" | jq_ "d['invoice']['tour']['name'].replace(' ','_')+'/'+str(d['invoice']['tour']['adults'])+'/'+d['invoice']['taxType']") Goa_Beach_Escape/2/igst
check "draft deleted" $(code -X DELETE $B/api/invoices/$(echo "$INV2" | jq_ "d['invoice']['_id']")) 200
check "overpayment rejected" $(code -d "{\"amount\":40000,\"date\":\"$TODAY\",\"method\":\"upi\"}" $B/api/invoices/$IID/payments) 400
check "partial payment" $(req -d "{\"amount\":10000,\"date\":\"$TODAY\",\"method\":\"upi\"}" $B/api/invoices/$IID/payments | jq_ "d['invoice']['status']") partial
check "cancel with payments blocked" $(code -X PATCH -d '{"state":"cancelled"}' $B/api/invoices/$IID) 400
check "lower total below paid blocked" $(code -X PATCH -d '{"items":[{"description":"x","quantity":1,"rate":5000}]}' $B/api/invoices/$IID) 400
check "pay balance -> paid" $(req -d "{\"amount\":23072.9,\"date\":\"$TODAY\",\"method\":\"bank_transfer\"}" $B/api/invoices/$IID/payments | jq_ "d['invoice']['status']+'/'+str(d['invoice']['balance'])") paid/0
TOK=$(req $B/api/invoices/$IID | jq_ "d['invoice']['shareToken']")
check "public invoice link" $(curl -s -o /dev/null -w "%{http_code}" $B/api/public/invoices/$TOK) 200
check "customer delete blocked (has invoices)" $(code -X DELETE $B/api/customers/$CID) 409

echo "Remarks & bill logos"
RM=$(req -d "{\"customer\":\"$CID\",\"issueDate\":\"$TODAY\",\"dueDate\":\"$NEXT\",\"remarks\":\"Early check-in requested\",\"items\":[{\"description\":\"Pkg\",\"quantity\":1,\"rate\":1000}]}" $B/api/invoices)
RID=$(echo "$RM" | jq_ "d['invoice']['_id']")
check "remarks saved on create" "$(echo "$RM" | jq_ "d['invoice']['remarks'].replace(' ','_')")" Early_check-in_requested
check "remarks updated" $(req -X PATCH -d '{"remarks":"Cake_included"}' $B/api/invoices/$RID | jq_ "d['invoice']['remarks']") Cake_included
check "remarks too long rejected" $(code -X PATCH -d "{\"remarks\":\"$(python3 -c 'print("x"*1001)')\"}" $B/api/invoices/$RID) 400
check "default bill logos = 7" $(req $B/api/settings | jq_ "len(d['settings']['invoice']['partnerLogos'])") 7
check "bad logo src rejected" $(code -X PATCH -d '{"invoice":{"partnerLogos":[{"name":"x","src":"https://evil.example/x.png"}]}}' $B/api/settings) 400
RT=$(req $B/api/invoices/$RID | jq_ "d['invoice']['shareToken']")
check "public link has remarks + logos" $(curl -s $B/api/public/invoices/$RT | jq_ "d['invoice']['remarks']+'/'+str(len(d['invoiceSettings']['partnerLogos']))") Cake_included/7
check "logo images public" $(curl -s -o /dev/null -w "%{http_code}" $B/brand/partners/jk-tourism.png) 200
echo "Part payments (instalments)"
PAST=$(date -d '-10 days' +%Y-%m-%d); P5=$(date -d '-5 days' +%Y-%m-%d); F20=$(date -d '+20 days' +%Y-%m-%d); F40=$(date -d '+40 days' +%Y-%m-%d)
check "percentages must total 100" $(code -d "{\"customer\":\"$CID\",\"issueDate\":\"$TODAY\",\"dueDate\":\"$NEXT\",\"installments\":[{\"label\":\"A\",\"percent\":30,\"dueDate\":\"$TODAY\"},{\"label\":\"B\",\"percent\":60,\"dueDate\":\"$NEXT\"}],\"items\":[{\"description\":\"Pkg\",\"quantity\":1,\"rate\":1000}]}" $B/api/invoices) 400
check "instalment before issue date rejected" $(code -d "{\"customer\":\"$CID\",\"issueDate\":\"$TODAY\",\"dueDate\":\"$NEXT\",\"installments\":[{\"label\":\"A\",\"percent\":100,\"dueDate\":\"$PAST\"}],\"items\":[{\"description\":\"Pkg\",\"quantity\":1,\"rate\":1000}]}" $B/api/invoices) 400
# issued 10 days ago: advance due 5 days ago (unpaid → overdue), interim +20d, final +40d
PI=$(req -d "{\"customer\":\"$CID\",\"issueDate\":\"$PAST\",\"dueDate\":\"$F40\",\"taxRate\":5,\"installments\":[{\"label\":\"Advance\",\"percent\":30,\"dueDate\":\"$P5\"},{\"label\":\"Interim\",\"percent\":50,\"dueDate\":\"$F20\"},{\"label\":\"Final\",\"percent\":20,\"dueDate\":\"$F40\"}],\"items\":[{\"description\":\"Kashmir pkg\",\"quantity\":3,\"rate\":33333}]}" $B/api/invoices)
PID=$(echo "$PI" | jq_ "d['invoice']['_id']")
check "instalment amounts sum to total exactly" $(echo "$PI" | jq_ "round(sum(i['amount'] for i in d['invoice']['installments']),2)==d['invoice']['total']") True
check "invoice due date = last instalment" $(echo "$PI" | jq_ "d['invoice']['dueDate'][:10]") $F40
check "unpaid past-due advance → overdue" $(echo "$PI" | jq_ "d['invoice']['status']") overdue
ADV=$(echo "$PI" | jq_ "d['invoice']['installments'][0]['amount']")
check "paying the advance → partly paid" $(req -d "{\"amount\":$ADV,\"date\":\"$TODAY\",\"method\":\"upi\"}" $B/api/invoices/$PID/payments | jq_ "d['invoice']['status']") partial
check "editing items rescales instalments" $(req -X PATCH -d '{"items":[{"description":"Kashmir pkg","quantity":3,"rate":40000}]}' $B/api/invoices/$PID | jq_ "round(sum(i['amount'] for i in d['invoice']['installments']),2)==d['invoice']['total'] and d['invoice']['installments'][0]['amount']==round(d['invoice']['total']*0.3,2)") True
check "schedule removable" $(req -X PATCH -d '{"installments":[]}' $B/api/invoices/$PID | jq_ "len(d['invoice']['installments'])") 0
echo "Payment QR settings"
check "bad UPI id rejected" $(code -X PATCH -d '{"invoice":{"upiId":"not a upi"}}' $B/api/settings) 400
check "UPI id + QR saved" $(req -X PATCH -d '{"invoice":{"upiId":"aalattravels@sbi","paymentQr":"data:image/png;base64,iVBORw0KGgo=","showPaymentQr":true}}' $B/api/settings | jq_ "d['settings']['invoice']['upiId']+'/'+str(d['settings']['invoice']['paymentQr'][:10])") aalattravels@sbi/data:image
check "QR reaches the public link" $(curl -s $B/api/public/invoices/$(req $B/api/invoices/$PID | jq_ "d['invoice']['shareToken']") | jq_ "d['invoiceSettings']['paymentQr'][:10]") data:image
req -X PATCH -d '{"invoice":{"paymentQr":""}}' $B/api/settings >/dev/null
echo "Invoice with advance already received"
CNT0=$(req "$B/api/invoices?limit=1" | jq_ "d['total']")
check "advance more than total refused" $(code -d "{\"customer\":\"$CID\",\"issueDate\":\"$TODAY\",\"dueDate\":\"$NEXT\",\"items\":[{\"description\":\"Pkg\",\"quantity\":1,\"rate\":10000}],\"taxRate\":0,\"advance\":{\"amount\":20000,\"date\":\"$TODAY\"}}" $B/api/invoices) 400
check "draft with advance refused" $(code -d "{\"customer\":\"$CID\",\"state\":\"draft\",\"issueDate\":\"$TODAY\",\"dueDate\":\"$NEXT\",\"items\":[{\"description\":\"Pkg\",\"quantity\":1,\"rate\":10000}],\"advance\":{\"amount\":2000,\"date\":\"$TODAY\"}}" $B/api/invoices) 400
check "advance dated in the future refused" $(code -d "{\"customer\":\"$CID\",\"issueDate\":\"$TODAY\",\"dueDate\":\"$NEXT\",\"items\":[{\"description\":\"Pkg\",\"quantity\":1,\"rate\":10000}],\"advance\":{\"amount\":2000,\"date\":\"$(date -d '+5 days' +%Y-%m-%d)\"}}" $B/api/invoices) 400
check "refused invoices don't use up numbers" $(req "$B/api/invoices?limit=1" | jq_ "d['total']") $CNT0
AV=$(req -d "{\"customer\":\"$CID\",\"issueDate\":\"$TODAY\",\"dueDate\":\"$NEXT\",\"items\":[{\"description\":\"Goa package\",\"quantity\":2,\"rate\":25000}],\"taxRate\":0,\"advance\":{\"amount\":15000,\"date\":\"$PAST\",\"method\":\"bank_transfer\",\"reference\":\"UTR123\"}}" $B/api/invoices)
AVID=$(echo "$AV" | jq_ "d['invoice']['_id']")
check "invoice created with the advance (paid before the invoice date)" $(echo "$AV" | jq_ "'%d/%d/%s' % (d['invoice']['amountPaid'], d['invoice']['balance'], d['invoice']['status'])") 15000/35000/partial
check "advance saved as first payment" $(echo "$AV" | jq_ "d['invoice']['payments'][0]['note'].replace(' ','_')+'|'+d['invoice']['payments'][0]['reference']") "Advance_received|UTR123"
check "balance paid later in parts (1)" $(req -d "{\"amount\":20000,\"date\":\"$TODAY\",\"method\":\"upi\"}" $B/api/invoices/$AVID/payments | jq_ "'%d/%s' % (d['invoice']['balance'], d['invoice']['status'])") 15000/partial
check "balance paid later in parts (2) → paid" $(req -d "{\"amount\":15000,\"date\":\"$TODAY\",\"method\":\"cash\"}" $B/api/invoices/$AVID/payments | jq_ "'%d/%s' % (d['invoice']['balance'], d['invoice']['status'])") 0/paid
check "advance = full amount → paid at once" $(req -d "{\"customer\":\"$CID\",\"issueDate\":\"$TODAY\",\"dueDate\":\"$NEXT\",\"items\":[{\"description\":\"Pkg\",\"quantity\":1,\"rate\":9000}],\"taxRate\":0,\"advance\":{\"amount\":9000,\"date\":\"$TODAY\"}}" $B/api/invoices | jq_ "d['invoice']['status']") paid
AS=$(req -d "{\"customer\":\"$CID\",\"issueDate\":\"$TODAY\",\"dueDate\":\"$NEXT\",\"items\":[{\"description\":\"Pkg\",\"quantity\":1,\"rate\":40000}],\"taxRate\":0,\"advance\":{\"amount\":10000,\"date\":\"$TODAY\"},\"installments\":[{\"label\":\"Advance (received)\",\"percent\":25,\"dueDate\":\"$TODAY\"},{\"label\":\"Balance\",\"percent\":75,\"dueDate\":\"$NEXT\"}]}" $B/api/invoices)
check "advance + balance schedule: advance part shows paid" $(req $B/api/invoices/$(echo "$AS" | jq_ "d['invoice']['_id']") | python3 -c "
import json,sys;d=json.load(sys.stdin);i=d['invoice'];print('%d/%d' % (i['amountPaid'], i['balance']))") 10000/30000
LV=$(req -d "{\"name\":\"Advance Lead\",\"phone\":\"9$(shuf -i 100000000-999999999 -n1)\"}" $B/api/leads | jq_ "d['lead']['_id']")
req -d "{\"lead\":\"$LV\",\"issueDate\":\"$TODAY\",\"dueDate\":\"$NEXT\",\"items\":[{\"description\":\"Pkg\",\"quantity\":1,\"rate\":1000}],\"advance\":{\"amount\":5000,\"date\":\"$TODAY\"}}" $B/api/invoices >/dev/null
check "invalid advance doesn't convert the lead" $(req $B/api/leads/$LV | jq_ "d['lead']['status']") new
echo "Itineraries"
check "itinerary needs a title" $(code -d '{"title":"x"}' $B/api/itineraries) 400
IT=$(req -d "{\"title\":\"Sikkim Family Tour\",\"customer\":\"$CID\",\"destination\":\"Sikkim\",\"startDate\":\"$NEXT\",\"adults\":2,\"children\":1,\"pricePerAdult\":20000,\"pricePerChild\":14000,\"days\":[{\"title\":\"Arrival\",\"meals\":{\"breakfast\":false,\"lunch\":false,\"dinner\":true}},{\"title\":\"Tsomgo Lake\",\"stay\":\"Gangtok\",\"meals\":{\"breakfast\":true,\"lunch\":false,\"dinner\":true}},{\"title\":\"Departure\"}]}" $B/api/itineraries)
ITID=$(echo "$IT" | jq_ "d['itinerary']['_id']")
check "itinerary created with guest name" "$(echo "$IT" | jq_ "d['itinerary']['guestName']!='' and len(d['itinerary']['days'])==3")" True
check "itinerary updated (days reordered)" $(req -X PATCH -d '{"days":[{"title":"Arrival"},{"title":"Departure"}],"status":"sent"}' $B/api/itineraries/$ITID | jq_ "str(len(d['itinerary']['days']))+'/'+d['itinerary']['status']") 2/sent
check "itinerary duplicated" $(req -X POST $B/api/itineraries/$ITID/duplicate | jq_ "d['itinerary']['status']+'/'+str(d['itinerary']['title'].endswith('(copy)'))") draft/True
ITOK=$(req $B/api/itineraries/$ITID | jq_ "d['itinerary']['shareToken']")
check "public itinerary link (no login, notes hidden)" $(curl -s $B/api/public/itineraries/$ITOK | jq_ "d['itinerary']['title'].replace(' ','_')+'/'+str('notes' in d['itinerary'])") Sikkim_Family_Tour/False
check "itinerary page public" $(curl -s -o /dev/null -w "%{http_code}" $B/it/$ITOK) 200
check "sharing split above adults rejected" $(code -d '{"title":"Bad split","adults":2,"adultsDouble":2,"adultsTriple":1}' $B/api/itineraries) 400
IP=$(req -d '{"title":"E2E Pricing","adults":5,"pricePerAdult":25000,"priceDouble":22000,"priceTriple":20000,"adultsDouble":2,"adultsTriple":3,"children":9,"childDetails":[{"age":5,"percent":60},{"age":3,"percent":0}],"bestTime":"Oct – Mar","showBestTime":true}' $B/api/itineraries)
IPID=$(echo "$IP" | jq_ "d['itinerary']['_id']")
check "children count follows child ages" $(echo "$IP" | jq_ "d['itinerary']['children']") 2
check "package value: 2 double + 3 triple + child 60% of per-person" $(req "$B/api/itineraries?q=E2E%20Pricing" | jq_ "int(d['items'][0]['total'])") $((2*22000+3*20000+15000))
check "PATCH can't put more on sharing than adults" $(code -X PATCH -d '{"adults":1}' $B/api/itineraries/$IPID) 400
check "partial update keeps other fields" $(req -X PATCH -d '{"title":"E2E Pricing 2"}' $B/api/itineraries/$IPID | jq_ "'%d/%d/%d' % (d['itinerary']['priceDouble'], d['itinerary']['adultsTriple'], len(d['itinerary']['childDetails']))") 22000/3/2
check "staff partial update keeps salary" $(SX=$(req -d '{"name":"E2E Patch Staff","salary":15000}' $B/api/staff | jq_ "d['staff']['_id']"); req -X PATCH -d '{"designation":"Driver"}' $B/api/staff/$SX | jq_ "int(d['staff']['salary'])"; req -X DELETE $B/api/staff/$SX >/dev/null) 15000
check "best time toggle saved" $(req -X PATCH -d '{"showBestTime":false}' $B/api/itineraries/$IPID | jq_ "d['itinerary']['showBestTime']") False
req -X DELETE $B/api/itineraries/$IPID >/dev/null
check "child price rules saved" $(req -X PATCH -d '{"pricing":{"childRules":[{"upToAge":4,"percent":0},{"upToAge":11,"percent":60},{"upToAge":17,"percent":100}]}}' $B/api/settings | jq_ "d['settings']['pricing']['childRules'][1]['percent']") 60
check "duplicate child age bands rejected" $(code -X PATCH -d '{"pricing":{"childRules":[{"upToAge":4,"percent":0},{"upToAge":4,"percent":50}]}}' $B/api/settings) 400
check "package double / triple price & exclusions saved" $(req $B/api/settings | python3 -c "import json,sys;d=json.load(sys.stdin);print(any(p.get('priceDouble',0)>0 and p.get('exclusions') for p in d['settings']['ai']['packages']))") True
check "letterhead contact details present" $(req $B/api/settings | jq_ "d['settings']['company']['email']+'|'+d['settings']['company']['website']") "aalat.info@gmail.com|www.planneraalat.com"
AI=$(req -d "{\"customer\":\"$CID\",\"issueDate\":\"$TODAY\",\"dueDate\":\"$NEXT\",\"taxRate\":0,\"installments\":[{\"label\":\"Advance\",\"percent\":$(python3 -c "print(round(14500/72500*100,6))"),\"dueDate\":\"$TODAY\"},{\"label\":\"Balance\",\"percent\":$(python3 -c "print(round(58000/72500*100,6))"),\"dueDate\":\"$NEXT\"}],\"items\":[{\"description\":\"Pkg\",\"quantity\":1,\"rate\":72500}]}" $B/api/invoices)
check "part payments entered as amounts keep exact rupees" $(echo "$AI" | jq_ "'%d/%d' % (d['invoice']['installments'][0]['amount'], d['invoice']['installments'][1]['amount'])") 14500/58000
IVI=$(req -d "{\"customer\":\"$CID\",\"itinerary\":\"$ITID\",\"issueDate\":\"$TODAY\",\"dueDate\":\"$NEXT\",\"items\":[{\"description\":\"Sikkim — per adult\",\"quantity\":2,\"rate\":20000}]}" $B/api/invoices | jq_ "d['invoice']['_id']")
check "invoice links back to itinerary (confirmed)" $(req $B/api/itineraries/$ITID | jq_ "d['itinerary']['status']+'/'+str(d['itinerary']['invoice']['_id']=='$IVI')") confirmed/True
echo "Invoice for a lead (auto-convert)"
LP="93$(shuf -i 10000000-99999999 -n1)"
L2=$(req -d "{\"name\":\"Invoice Lead\",\"phone\":\"$LP\",\"destination\":\"Goa\"}" $B/api/leads | jq_ "d['lead']['_id']")
check "no customer and no lead rejected" $(code -d "{\"issueDate\":\"$TODAY\",\"dueDate\":\"$NEXT\",\"items\":[{\"description\":\"Pkg\",\"quantity\":1,\"rate\":100}]}" $B/api/invoices) 400
check "invalid invoice does not convert the lead" $(code -d "{\"lead\":\"$L2\",\"issueDate\":\"$TODAY\",\"dueDate\":\"$NEXT\",\"items\":[{\"description\":\"Pkg\",\"quantity\":1,\"rate\":0}]}" $B/api/invoices)/$(req $B/api/leads/$L2 | jq_ "d['lead']['status']") 400/new
IL=$(req -d "{\"lead\":\"$L2\",\"issueDate\":\"$TODAY\",\"dueDate\":\"$NEXT\",\"items\":[{\"description\":\"Goa pkg\",\"quantity\":1,\"rate\":100000}]}" $B/api/invoices)
check "invoice billed to a lead created" $(echo "$IL" | jq_ "d['invoice']['total']") 105000
LC=$(req $B/api/leads/$L2 | jq_ "d['lead']['status']+'/'+str(d['lead']['customer'])")
check "lead converted + invoice billed to its customer" $LC "converted/$(echo "$IL" | jq_ "d['invoice']['customer']")"
echo "Lead capture webhook"
KEY=$(req $B/api/settings | jq_ "d['settings']['leads']['captureApiKey']")
WP="97$(shuf -i 10000000-99999999 -n1)"
check "bad key rejected" $(curl -s -o /dev/null -w "%{http_code}" -H 'content-type: application/json' -H 'X-API-Key: wrong' -d '{"name":"x","phone":"9999999999"}' $B/api/webhooks/leads) 401
R1=$(curl -s -H 'content-type: application/json' -H "X-API-Key: $KEY" -d "{\"name\":\"Web Lead\",\"phone\":\"$WP\",\"source\":\"facebook\",\"campaign\":\"FB test\",\"destination\":\"Kerala\"}" $B/api/webhooks/leads)
check "webhook created lead" $(echo "$R1" | jq_ "d['created']") True
R2=$(curl -s -H 'content-type: application/x-www-form-urlencoded' --data "key=$KEY&name=Web+Lead&phone=$WP&message=again" "$B/api/webhooks/leads?key=$KEY")
check "repeat enquiry dedupes" $(echo "$R2" | jq_ "d['created']") False
GL=$(curl -s -H 'content-type: application/json' -d "{\"google_key\":\"$KEY\",\"campaign_id\":42,\"user_column_data\":[{\"column_id\":\"FULL_NAME\",\"string_value\":\"Google Person\"},{\"column_id\":\"PHONE_NUMBER\",\"string_value\":\"+91 96$(shuf -i 10000000-99999999 -n1)\"}]}" $B/api/webhooks/leads)
check "google ads lead form" $(echo "$GL" | jq_ "d['created']") True
check "source mapped to meta_ads" $(req $B/api/leads/$(echo "$R1" | jq_ "d['leadId']") | jq_ "d['lead']['source']") meta_ads

echo "WhatsApp webhook"
check "verify token wrong -> 403" $(curl -s -o /dev/null -w "%{http_code}" "$B/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=bad&hub.challenge=1") 403
WA="9198$(shuf -i 10000000-99999999 -n1)"
MSG="{\"entry\":[{\"changes\":[{\"value\":{\"contacts\":[{\"wa_id\":\"$WA\",\"profile\":{\"name\":\"Sunita\"}}],\"messages\":[{\"id\":\"wamid.TEST$WA\",\"from\":\"$WA\",\"type\":\"text\",\"text\":{\"body\":\"Namaste, Kashmir package for 4 people in April?\"},\"referral\":{\"headline\":\"Kashmir Snow Sale\"}}]}}]}]}"
check "inbound message processed" $(curl -s -o /dev/null -w "%{http_code}" -H 'content-type: application/json' -d "$MSG" $B/api/webhooks/whatsapp) 200
curl -s -o /dev/null -H 'content-type: application/json' -d "$MSG" $B/api/webhooks/whatsapp
CONV=$(req "$B/api/conversations?q=$WA")
CVID=$(echo "$CONV" | jq_ "d['items'][0]['_id']")
check "duplicate webhook delivery ignored (2 messages)" $(req $B/api/conversations/$CVID | jq_ "len(d['messages'])") 2
check "lead from CTWA ad = meta_ads, Kashmir" $(req $B/api/conversations/$CVID | jq_ "d['lead']['source']+'/'+d['lead']['destination']+'/'+str(d['lead']['travellers']['adults'])") meta_ads/Kashmir/4

echo "AI sandbox"
SP="91999$(shuf -i 1000000-9999999 -n1)"
S1=$(req -d "{\"phone\":\"$SP\",\"name\":\"Sandbox\",\"text\":\"Hi, Goa trip for 2 in December\"}" $B/api/ai/simulate)
check "sandbox lead interested" $(echo "$S1" | jq_ "d['lead']['status']") interested
S2=$(req -d "{\"phone\":\"$SP\",\"text\":\"Let me discuss with family, will let you know next week\"}" $B/api/ai/simulate)
check "status -> follow_up" $(echo "$S2" | jq_ "d['lead']['status']") follow_up
check "AI follow-up created" $(echo "$S2" | jq_ "bool(d['result'].get('followUpCreated'))") True
S3=$(req -d "{\"phone\":\"$SP\",\"text\":\"not interested anymore, thanks\"}" $B/api/ai/simulate)
check "status -> not_interested" $(echo "$S3" | jq_ "d['lead']['status']") not_interested
check "auto follow-ups cancelled" $(echo "$S3" | jq_ "len([f for f in d['followUps'] if f['status']=='pending'])") 0
check "sandbox reset" $(code -X DELETE "$B/api/ai/simulate?phone=$SP") 200

echo "Staff, attendance & payroll"
SEMAIL="staff$(date +%s%N | tail -c 7)@test.aalat"
PRIYA=$(req -d "{\"name\":\"Test Staff\",\"userId\":\"${SEMAIL%%@*}\",\"email\":\"$SEMAIL\",\"password\":\"Staff@1234\",\"role\":\"agent\"}" $B/api/users | jq_ "d['user']['_id']")
SID=$(req -d "{\"name\":\"Test Staff\",\"type\":\"office\",\"salaryType\":\"monthly\",\"salary\":26000,\"user\":\"$PRIYA\",\"joinDate\":\"2025-01-01\"}" $B/api/staff | jq_ "d['staff']['_id']")
check "staff created + linked to login" $([ -n "$SID" ] && echo ok) ok
check "same login can't be linked twice" $(code -d "{\"name\":\"Dup\",\"user\":\"$PRIYA\"}" $B/api/staff) 409
AG=$(mktemp); curl -s -c $AG -H 'content-type: application/json' -d "{\"email\":\"$SEMAIL\",\"password\":\"Staff@1234\"}" $B/api/auth/login >/dev/null
agent(){ curl -s -b $AG -H 'content-type: application/json' "$@"; }
agentcode(){ curl -s -o /dev/null -w "%{http_code}" -b $AG -H 'content-type: application/json' "$@"; }
check "agent check-in" $(agent -d '{"action":"in"}' $B/api/attendance/me | jq_ "d['record']['status']+'/'+str(bool(d['record']['inTime']))") present/True
check "double check-in blocked" $(agentcode -d '{"action":"in"}' $B/api/attendance/me) 409
check "agent steps out (outing)" $(agent -d '{"action":"out","note":"Bank work"}' $B/api/attendance/me | jq_ "d['record']['punches'][-1]['kind']+'|'+d['record']['punches'][-1]['note'].replace(' ','_')") "out|Bank_work"
check "double clock-out blocked" $(agentcode -d '{"action":"out"}' $B/api/attendance/me) 409
check "back in after outing clears leaving time" $(agent -d '{"action":"in"}' $B/api/attendance/me | jq_ "str(len(d['record']['punches']))+'|'+str('outTime' in d['record'])") "3|False"
check "first check-in time kept" $(agent $B/api/attendance/me | jq_ "d['record']['inTime']==d['record']['punches'][0]['at']") True
check "agent check-out" $(agent -d '{"action":"out"}' $B/api/attendance/me | jq_ "bool(d['record']['outTime']) and len(d['record']['punches'])==4") True
LF=$(date -d '+3 days' +%Y-%m-%d); LT=$(date -d '+9 days' +%Y-%m-%d)
check "leave request (weekly offs skipped)" $(agent -d "{\"action\":\"leave\",\"from\":\"$LF\",\"to\":\"$LT\",\"leaveType\":\"casual\",\"note\":\"Family function\"}" $B/api/attendance/me | jq_ "d['days']") 6
check "agent cannot open payroll" $(agentcode $B/api/payroll) 403
check "agent cannot edit others' attendance" $(agentcode -X PUT -d "{\"staff\":\"$SID\",\"date\":\"$TODAY\",\"status\":\"absent\"}" $B/api/attendance) 403
LIDS=$(req $B/api/attendance/leaves | jq_ "','.join(r['_id'] for r in d['items'] if r['staff']['_id']=='$SID')")
check "admin approves leave" $(req -X PATCH -d "{\"ids\":[\"$(echo $LIDS | sed 's/,/","/g')\"],\"approval\":\"approved\"}" $B/api/attendance/leaves | jq_ "d['updated']") 6
check "out-before-in rejected" $(code -X PUT -d "{\"staff\":\"$SID\",\"date\":\"$TODAY\",\"status\":\"present\",\"inTime\":\"18:00\",\"outTime\":\"10:00\"}" $B/api/attendance) 400
check "future attendance rejected" $(code -X PUT -d "{\"staff\":\"$SID\",\"date\":\"$NEXT\",\"status\":\"present\"}" $B/api/attendance) 400
TS=$(req $B/api/attendance/timesheet?month=$(TZ=Asia/Kolkata date +%Y-%m))
check "timesheet: stamps & one outing" $(echo "$TS" | jq_ "[r for r in d['rows'] if r['staffId']=='$SID' and r['date']=='$(TZ=Asia/Kolkata date +%Y-%m-%d)'][0]['outings']") 1
DRV=$(req -d '{"name":"E2E Driver","type":"driver","salaryType":"daily","salary":800}' $B/api/staff | jq_ "d['staff']['_id']")
check "admin clocks in staff without login" $(req -d "{\"staff\":\"$DRV\",\"action\":\"in\"}" $B/api/attendance/punch | jq_ "d['record']['punches'][0]['source']+'|'+d['record']['status']") "admin|present"
check "admin clock-in twice blocked" $(code -d "{\"staff\":\"$DRV\",\"action\":\"in\"}" $B/api/attendance/punch) 409
check "admin clocks out" $(req -d "{\"staff\":\"$DRV\",\"action\":\"out\"}" $B/api/attendance/punch | jq_ "bool(d['record']['outTime'])") True
req -X DELETE $B/api/staff/$DRV >/dev/null
check "agent can't clock others" $(agentcode -d "{\"staff\":\"$SID\",\"action\":\"in\"}" $B/api/attendance/punch) 403
check "late flagged (11:05 > 10:00+15m)" $(req -X PUT -d "{\"staff\":\"$SID\",\"date\":\"$TODAY\",\"status\":\"present\",\"inTime\":\"11:05\",\"outTime\":\"19:00\"}" $B/api/attendance | jq_ "d['record']['late']") True
check "typed-in times marked as manual" $(req "$B/api/attendance?date=$TODAY" | jq_ "[r for r in d['records'] if r['staff']=='$SID'][0]['manual']") True
LM=$(date -d "$(date +%Y-%m-01) -1 day" +%Y-%m)
check "advance recorded" $(req -d '{"amount":5000,"date":"'$TODAY'","note":"Festival"}' $B/api/staff/$SID/advances | jq_ "d['advance']['amount']") 5000
check "payroll generated for last month" $(req -d "{\"month\":\"$LM\"}" $B/api/payroll | jq_ "d['created']>0") True
PR=$(req "$B/api/payroll?month=$LM" | jq_ "next(r['_id'] for r in d['items'] if r['staff']['_id']=='$SID')")
check "salary = full monthly salary (attendance not deducted)" $(req "$B/api/payroll?month=$LM" | jq_ "next(int(r['earned']) for r in d['items'] if r['_id']=='$PR')") 26000
check "advance auto-deducted from salary" $(req "$B/api/payroll?month=$LM" | jq_ "next(int(r['advanceDeduction']) for r in d['items'] if r['_id']=='$PR')") 5000
check "daily-wage staff not on monthly payroll" $(req "$B/api/payroll?month=$LM" | jq_ "all(r['salaryType']=='monthly' for r in d['items'])") True
check "allowances ignored" $(req -X PATCH -d '{"allowances":999}' $B/api/payroll/$PR | jq_ "int(d['payroll']['allowances'])") 0
check "over-recovery blocked" $(code -X PATCH -d '{"advanceDeduction":6000,"bonus":40000}' $B/api/payroll/$PR) 400
check "adjust: bonus + 5000 advance recovery" $(req -X PATCH -d '{"bonus":40000,"advanceDeduction":5000}' $B/api/payroll/$PR | jq_ "d['payroll']['net']==d['payroll']['earned']+40000-5000") True
check "mark paid → advance recovered" $(req -d "{\"date\":\"$TODAY\",\"method\":\"upi\"}" $B/api/payroll/$PR/pay >/dev/null; req $B/api/staff/$SID/advances | jq_ "d['items'][0]['recovered']") 5000
check "paid payroll locked" $(code -X PATCH -d '{"bonus":1}' $B/api/payroll/$PR) 409
check "advance with recovery can't be deleted" $(code -X DELETE $B/api/staff/advances/$(req $B/api/staff/$SID/advances | jq_ "d['items'][0]['_id']")) 409
check "reopen → advance restored" $(req -X POST $B/api/payroll/$PR/reopen >/dev/null; req $B/api/staff/$SID/advances | jq_ "d['items'][0]['recovered']") 0
check "future payroll month rejected" $(code -d '{"month":"2099-01"}' $B/api/payroll) 400
echo "Operations (tour cost sheet, vendors, inventory)"
VH=$(req -d '{"name":"E2E Lake Resort","type":"hotel","phone":"9876500011"}' $B/api/vendors | jq_ "d['vendor']['_id']")
VG=$(req -d '{"name":"E2E Grocers","type":"grocery"}' $B/api/vendors | jq_ "d['vendor']['_id']")
check "vendor created" $([ -n "$VH" ] && echo ok) ok
check "tour end before start rejected" $(code -d "{\"name\":\"Bad dates\",\"startDate\":\"$NEXT\",\"endDate\":\"$TODAY\"}" $B/api/tours) 400
TID=$(req -d "{\"name\":\"E2E Kashmir Group\",\"destination\":\"Srinagar\",\"startDate\":\"$TODAY\",\"endDate\":\"$NEXT\",\"pax\":12}" $B/api/tours | jq_ "d['tour']['_id']")
check "tour created" $([ -n "$TID" ] && echo ok) ok
check "advance above amount rejected" $(code -d "{\"section\":\"hotels\",\"hotelName\":\"X\",\"amount\":1000,\"advance\":2000}" $B/api/tours/$TID/lines) 400
check "check-out before check-in rejected" $(code -d "{\"section\":\"hotels\",\"hotelName\":\"X\",\"checkIn\":\"$NEXT\",\"checkOut\":\"$TODAY\",\"amount\":1000}" $B/api/tours/$TID/lines) 400
R=$(req -d "{\"section\":\"hotels\",\"vendor\":\"$VH\",\"hotelName\":\"Lake Resort\",\"checkIn\":\"$TODAY\",\"checkOut\":\"$NEXT\",\"rooms\":6,\"amount\":60000,\"advance\":20000}" $B/api/tours/$TID/lines)
check "hotel line: advance & due" $(echo "$R" | jq_ "'%d/%d' % (d['tour']['hotels'][0]['paid'], d['tour']['hotels'][0]['due'])") 20000/40000
HL=$(echo "$R" | jq_ "d['tour']['hotels'][0]['_id']")
R=$(req -d "{\"section\":\"cars\",\"vehicleType\":\"Tempo Traveller\",\"carNumber\":\"JK01AB1234\",\"driverName\":\"Bashir\",\"driverPhone\":\"9906000000\",\"amount\":25000,\"advance\":5000}" $B/api/tours/$TID/lines)
check "car line keeps car & driver number" $(echo "$R" | jq_ "d['tour']['cars'][0]['carNumber']+'/'+d['tour']['cars'][0]['driverPhone']") JK01AB1234/9906000000
SID2=$(req -d '{"name":"E2E Tour Manager","type":"tour_manager","salaryType":"daily","salary":1500}' $B/api/staff | jq_ "d['staff']['_id']")
R=$(req -d "{\"section\":\"staff\",\"staff\":\"$SID2\",\"days\":7,\"amount\":10500,\"advance\":3000}" $B/api/tours/$TID/lines)
check "staff line takes name from staff" $(echo "$R" | jq_ "d['tour']['staff'][0]['name']=='E2E Tour Manager'") True
check "staff line needs name or staff" $(code -d '{"section":"staff","amount":100}' $B/api/tours/$TID/lines) 400
req -d "{\"section\":\"expenses\",\"category\":\"train\",\"description\":\"12 x 3AC\",\"amount\":18000,\"advance\":18000}" $B/api/tours/$TID/lines >/dev/null
R=$(req -d "{\"section\":\"expenses\",\"category\":\"meat_fish\",\"description\":\"Chicken 10kg\",\"amount\":2600}" $B/api/tours/$TID/lines)
R2=$(req -d "{\"section\":\"expenses\",\"stage\":\"post\",\"category\":\"coolie\",\"description\":\"Coolie at Howrah\",\"amount\":900,\"advance\":900}" $B/api/tours/$TID/lines)
check "coolie charge under post-inventory head" $(echo "$R2" | jq_ "int(d['summary']['heads']['coolie']['post']['amount'])") 900
check "stage totals add up to total investment" $(echo "$R2" | jq_ "d['summary']['stages']['pre']['amount']+d['summary']['stages']['post']['amount']==d['summary']['cost']") True
check "old categories fold into the 9 heads" $(echo "$R2" | jq_ "int(d['summary']['heads']['grocery']['pre']['amount'])") 2600
check "unknown expense head rejected" $(code -d '{"section":"expenses","category":"party","amount":1}' $B/api/tours/$TID/lines) 400
CL=$(echo "$R2" | jq_ "[e['_id'] for e in d['tour']['expenses'] if e['category']=='coolie'][0]")
req -X DELETE "$B/api/tours/$TID/lines/$CL?section=expenses" >/dev/null
check "total investment" $(echo "$R" | jq_ "int(d['summary']['cost'])") 116100
check "total paid" $(echo "$R" | jq_ "int(d['summary']['paid'])") 46000
check "total due" $(echo "$R" | jq_ "int(d['summary']['due'])") 70100
check "category breakdown (train)" $(echo "$R" | jq_ "int(d['summary']['categories']['train']['amount'])") 18000
check "overpay on line rejected" $(code -d "{\"section\":\"hotels\",\"amount\":50000,\"date\":\"$TODAY\"}" $B/api/tours/$TID/lines/$HL/payments) 400
R=$(req -d "{\"section\":\"hotels\",\"amount\":40000,\"date\":\"$TODAY\",\"method\":\"bank_transfer\"}" $B/api/tours/$TID/lines/$HL/payments)
check "hotel settled" $(echo "$R" | jq_ "int(d['tour']['hotels'][0]['due'])") 0
check "amount below paid rejected" $(code -X PATCH -d "{\"section\":\"hotels\",\"hotelName\":\"Lake Resort\",\"amount\":100}" $B/api/tours/$TID/lines/$HL) 400
PID=$(echo "$R" | jq_ "d['tour']['hotels'][0]['payments'][1]['_id']")
check "payment removed" $(req -X DELETE "$B/api/tours/$TID/lines/$HL/payments?section=hotels&payment=$PID" | jq_ "int(d['tour']['hotels'][0]['due'])") 40000
check "vendor ledger due" $(req $B/api/vendors/$VH | jq_ "int(d['totals']['due'])") 40000
check "link invoice → revenue & profit" $(req -X PATCH -d "{\"name\":\"E2E Kashmir Group\",\"destination\":\"Srinagar\",\"startDate\":\"$TODAY\",\"endDate\":\"$NEXT\",\"pax\":12,\"invoices\":[\"$IID\"]}" $B/api/tours/$TID | jq_ "'%d' % (d['summary']['revenue'] - d['summary']['cost'] - d['summary']['profit'])") 0
check "find tour by invoice" $(req "$B/api/tours?invoice=$IID" | jq_ "len(d['items'])") 1
check "operation file from invoice reuses tour" $(req -d "{\"fromInvoice\":\"$IID\"}" $B/api/tours | jq_ "d.get('existed')") True
echo "Inventory"
IT=$(req -d '{"name":"E2E Basmati rice","category":"grocery","unit":"kg","minStock":10}' $B/api/inventory | jq_ "d['item']['_id']")
req -d "{\"type\":\"in\",\"quantity\":50,\"rate\":80,\"paid\":2000,\"vendor\":\"$VG\",\"date\":\"$TODAY\"}" $B/api/inventory/$IT/movements >/dev/null
check "moving average cost" $(req -d "{\"type\":\"in\",\"quantity\":50,\"rate\":100,\"paid\":0,\"date\":\"$TODAY\"}" $B/api/inventory/$IT/movements | jq_ "'%g/%g' % (d['item']['stock'], d['item']['avgCost'])") 100/90
check "issue more than stock rejected" $(code -d "{\"type\":\"out\",\"quantity\":500,\"tour\":\"$TID\",\"date\":\"$TODAY\"}" $B/api/inventory/$IT/movements) 400
OUT=$(req -d "{\"type\":\"out\",\"quantity\":20,\"tour\":\"$TID\",\"date\":\"$TODAY\"}" $B/api/inventory/$IT/movements | jq_ "d['movement']['_id']")
check "issue lowers stock" $(req $B/api/inventory/$IT | jq_ "'%g' % d['item']['stock']") 80
check "issue adds tour grocery line at avg cost" $(req $B/api/tours/$TID | jq_ "int(d['summary']['categories']['grocery']['amount'])") $((1800+2600))
check "vendor purchase due" $(req $B/api/vendors/$VG | jq_ "int(d['totals']['due'])") 2000
check "negative adjust beyond stock rejected" $(code -d "{\"type\":\"adjust\",\"quantity\":-500,\"date\":\"$TODAY\",\"note\":\"recount\"}" $B/api/inventory/$IT/movements) 400
GL=$(req $B/api/tours/$TID | jq_ "[e for e in d['tour']['expenses'] if e.get('stockMovement')][0]['_id']")
req -X DELETE "$B/api/tours/$TID/lines/$GL?section=expenses" >/dev/null
check "deleting store line returns stock" $(req $B/api/inventory/$IT | jq_ "'%g' % d['item']['stock']") 100
check "store issue recorded under post-inventory" $(OUT2=$(req -d "{\"type\":\"in\",\"quantity\":5,\"rate\":100,\"paid\":500,\"date\":\"$TODAY\"}" $B/api/inventory/$IT/movements >/dev/null; req -d "{\"type\":\"out\",\"quantity\":2,\"tour\":\"$TID\",\"stage\":\"post\",\"date\":\"$TODAY\"}" $B/api/inventory/$IT/movements >/dev/null); req $B/api/tours/$TID | jq_ "[e['stage'] for e in d['tour']['expenses'] if e.get('stockMovement')][-1]") post
check "low stock flag" $(req -d "{\"type\":\"adjust\",\"quantity\":-95,\"date\":\"$TODAY\",\"note\":\"damaged\"}" $B/api/inventory/$IT/movements >/dev/null; req $B/api/inventory | jq_ "[i for i in d['items'] if i['_id']=='$IT'][0]['low']") True
check "delete purchase already used blocked" $(code -X DELETE $B/api/inventory/movements/$(req $B/api/inventory/$IT | jq_ "[m for m in d['movements'] if m['type']=='in'][-1]['_id']")) 409
check "item with history can't be deleted" $(code -X DELETE $B/api/inventory/$IT) 409
check "used vendor is deactivated not deleted" $(req -X DELETE $B/api/vendors/$VH | jq_ "d.get('deactivated')") True
OUT=$(req -d "{\"type\":\"out\",\"quantity\":5,\"tour\":\"$TID\",\"date\":\"$TODAY\"}" $B/api/inventory/$IT/movements | jq_ "d['movement']['_id']")
check "deleting tour returns issued stock" $(req -X DELETE $B/api/tours/$TID >/dev/null; req $B/api/inventory/$IT | jq_ "'%g' % d['item']['stock']") 10
req -X DELETE $B/api/staff/$SID2 >/dev/null
echo "Guest bookings (group departure register)"
GT=$(req -d "{\"name\":\"E2E Desert Group\",\"startDate\":\"$NEXT\",\"pax\":10}" $B/api/tours | jq_ "d['tour']['_id']")
check "activity rates saved" $(req -X PUT -d '{"activities":[{"name":"Jeep safari","rate":700},{"name":"Camel ride","rate":200}]}' $B/api/tours/$GT/activities | jq_ "len(d['tour']['activities'])") 2
check "duplicate activity names rejected" $(code -X PUT -d '{"activities":[{"name":"Jeep","rate":1},{"name":"jeep","rate":2}]}' $B/api/tours/$GT/activities) 400
check "advance above package rejected" $(code -d "{\"guestName\":\"Over Pay\",\"amount\":1000,\"initial\":{\"package\":[{\"amount\":2000,\"date\":\"$TODAY\"}]}}" $B/api/tours/$GT/bookings) 400
R=$(req -d "{\"guestName\":\"E2E Sourav\",\"phone\":\"98365 53074\",\"billNo\":\"1485\",\"adults\":3,\"children\":2,\"rooms\":2,\"amount\":90000,\"ticket\":{\"mode\":\"by_us\",\"details\":\"3AC\",\"amount\":21400,\"status\":\"booked\"},\"addOns\":[{\"name\":\"Jeep safari\",\"persons\":5,\"rate\":700}],\"initial\":{\"package\":[{\"amount\":20000,\"date\":\"$TODAY\"},{\"amount\":30000,\"date\":\"$TODAY\"}],\"ticket\":[{\"amount\":11800,\"date\":\"$TODAY\"},{\"amount\":9600,\"date\":\"$TODAY\"}],\"addOn\":[{\"amount\":3500,\"date\":\"$TODAY\"}]}}" $B/api/tours/$GT/bookings)
BK=$(echo "$R" | jq_ "d['tour']['bookings'][0]['_id']")
check "booking: package due" $(echo "$R" | jq_ "int(d['tour']['bookings'][0]['money']['pkgDue'])") 40000
check "booking: ticket & jeep settled" $(echo "$R" | jq_ "'%d/%d' % (d['tour']['bookings'][0]['money']['ticketDue'], d['tour']['bookings'][0]['money']['addOnDue'])") 0/0
check "booking pax counted" $(echo "$R" | jq_ "'%d+%d' % (d['bookingTotals']['adults'], d['bookingTotals']['children'])") 3+2
check "bookings count as tour revenue" $(echo "$R" | jq_ "int(d['summary']['revenue'])") 114900
check "overpay on package rejected" $(code -d "{\"kind\":\"package\",\"amount\":50000,\"date\":\"$TODAY\"}" $B/api/tours/$GT/bookings/$BK/payments) 400
check "package instalment recorded" $(req -d "{\"kind\":\"package\",\"amount\":40000,\"date\":\"$TODAY\"}" $B/api/tours/$GT/bookings/$BK/payments | jq_ "d['tour']['bookings'][0]['money']['payStatus']") paid
check "can't lower package below received" $(code -X PATCH -d '{"guestName":"E2E Sourav","amount":50000,"ticket":{"mode":"by_us","amount":21400,"status":"booked"},"addOns":[{"name":"Jeep safari","persons":5,"rate":700}]}' $B/api/tours/$GT/bookings/$BK) 400
check "can't switch to own ticket while holding ticket money" $(code -X PATCH -d '{"guestName":"E2E Sourav","amount":90000,"ticket":{"mode":"own"},"addOns":[{"name":"Jeep safari","persons":5,"rate":700}]}' $B/api/tours/$GT/bookings/$BK) 400
R=$(req -X PATCH -d '{"guestName":"E2E Sourav","phone":"9836553074","amount":90000,"ticket":{"mode":"by_us","amount":21400,"refunded":21400,"status":"cancelled"},"addOns":[{"name":"Jeep safari","persons":5,"rate":700}]}' $B/api/tours/$GT/bookings/$BK)
check "cancelled + refunded ticket: nothing due" $(echo "$R" | jq_ "'%d/%d' % (d['tour']['bookings'][0]['money']['ticketCharge'], d['tour']['bookings'][0]['money']['due'])") 0/0
check "ticket payment kept after edit" $(echo "$R" | jq_ "len(d['tour']['bookings'][0]['ticket']['payments'])") 2
check "ticket payment on cancelled ticket rejected" $(code -d "{\"kind\":\"ticket\",\"amount\":100,\"date\":\"$TODAY\"}" $B/api/tours/$GT/bookings/$BK/payments) 400
R=$(req -d '{"guestName":"E2E Spot Payer","amount":45000,"addOns":[{"name":"Jeep safari","persons":3,"rate":700},{"name":"Camel ride","persons":3,"rate":200}],"payAtSpot":true}' $B/api/tours/$GT/bookings)
check "pay-at-spot total" $(echo "$R" | jq_ "int(d['bookingTotals']['dueOnSpot'])") 2700
B2=$(echo "$R" | jq_ "d['tour']['bookings'][1]['_id']")
check "cancelled booking left out of totals" $(req -X PATCH -d '{"guestName":"E2E Spot Payer","amount":45000,"status":"cancelled"}' $B/api/tours/$GT/bookings/$B2 | jq_ "'%d/%d' % (d['bookingTotals']['bookings'], d['bookingTotals']['cancelled'])") 1/1
check "booking deleted" $(req -X DELETE $B/api/tours/$GT/bookings/$B2 | jq_ "len(d['tour']['bookings'])") 1
check "tour list shows booking count" $(req "$B/api/tours?q=E2E%20Desert" | jq_ "d['items'][0]['counts']['bookings']") 1
req -X DELETE $B/api/tours/$GT >/dev/null
echo "Sales reports"
W=$(req "$B/api/reports/sales?period=week")
check "weekly report starts on Monday" $(echo "$W" | jq_ "__import__('datetime').date.fromisoformat(d['key']).weekday()") 0
check "weekly sales = sum of listed sales" $(echo "$W" | jq_ "round(sum(x['value'] for x in d['sales']),2)==d['summary']['sales']") True
check "weekly received = sum of listed payments" $(echo "$W" | jq_ "round(sum(x['amount'] for x in d['receipts']),2)==d['summary']['collected']") True
check "weekly trend: 12 weeks, last = this week" $(echo "$W" | jq_ "str(len(d['trend']))+'/'+str(d['trend'][-1]['billed']==d['summary']['sales'])") 12/True
check "this week includes today's invoice" $(echo "$W" | jq_ "any(x['ref']=='$(req $B/api/invoices/$IID | jq_ "d['invoice']['number']")' for x in d['sales'])") True
M=$(req "$B/api/reports/sales?period=month")
check "monthly report = this month" $(echo "$M" | jq_ "d['key']") $(TZ=Asia/Kolkata date +%Y-%m)
check "month sales ≥ week sales" $(python3 -c "print($(echo "$M" | jq_ "d['summary']['sales']") >= $(echo "$W" | jq_ "d['summary']['sales']") or '$(TZ=Asia/Kolkata date +%d)' < '07')") True
check "previous month navigation" $(req "$B/api/reports/sales?period=month&key=2026-01" | jq_ "d['prevKey']+'/'+d['nextKey']") 2025-12/2026-02
check "any date maps to its week's Monday" $(req "$B/api/reports/sales?period=week&key=2026-12-03" | jq_ "d['key']") 2026-11-30
check "bad period rejected" $(code "$B/api/reports/sales?period=year") 400
echo "Google Sheet auto-import"
SHEETF=${SHEET_FILE:-}
if [ -n "$SHEETF" ]; then
U1=$(date +%s%N | tail -c 9)
printf 'Timestamp,Customer Name,Contact Number,Email,Destination,No of Persons,Remarks,Hotel\n1/12,Sheet Alpha,98%s01,,Goa,2,Honeymoon,3 star\n1/12,Sheet Beta,98%s02,beta@x.in,Kashmir,4 adults,,\n1/12,No Contact,,,Goa,,,\n' $U1 $U1 > $SHEETF
check "non-Google link rejected" $(code -d '{"url":"https://example.com/sheet.csv"}' $B/api/lead-sheets/preview) 400
check "unshared sheet explained" $(req -d '{"url":"http://127.0.0.1:3199/private"}' $B/api/lead-sheets/preview | jq_ "'Anyone with the link' in d['error']") True
PV=$(req -d '{"url":"http://127.0.0.1:3199/sheet.csv"}' $B/api/lead-sheets/preview)
check "preview guesses columns" $(echo "$PV" | jq_ "d['mapping']['phone']+'|'+d['mapping']['name']" | tr " " "_") "Contact_Number|Customer_Name"
check "preview: rows with a contact" $(echo "$PV" | jq_ "'%d/%d' % (d['withContact'], d['total'])") 2/3
SH=$(req -d '{"name":"E2E Leads sheet","url":"http://127.0.0.1:3199/sheet.csv","startWith":"all","intervalMinutes":5}' $B/api/lead-sheets)
SHID=$(echo "$SH" | jq_ "d['sheet']['_id']")
check "first sync imports existing rows" $(echo "$SH" | jq_ "'%d/%d' % (d['sync']['result']['created'], d['sync']['result']['noContact'])") 2/1
check "lead created from sheet row" $(req "$B/api/leads?q=Sheet%20Alpha" | jq_ "d['items'][0]['source']+'|'+d['items'][0]['destination']") "sheet|Goa"
check "extra columns kept in notes" $(req $B/api/leads/$(req "$B/api/leads?q=Sheet%20Alpha" | jq_ "d['items'][0]['_id']") | jq_ "'Hotel: 3 star' in d['lead']['requirements']") True
check "re-sync adds nothing new" $(req -X POST $B/api/lead-sheets/$SHID/sync | jq_ "'%d/%d' % (d['result']['created'], d['result']['skipped'])") 0/2
printf '1/12,Sheet Gamma,98%s03,,Kerala,3,New row,\n' $U1 >> $SHEETF
check "new row in sheet → new lead" $(req -X POST $B/api/lead-sheets/$SHID/sync | jq_ "d['result']['created']") 1
check "lead assigned round-robin" $(req "$B/api/leads?q=Sheet%20Gamma" | jq_ "bool(d['items'][0].get('assignedTo'))") True
check "deleting a lead doesn't bring it back" $(req -X DELETE $B/api/leads/$(req "$B/api/leads?q=Sheet%20Gamma" | jq_ "d['items'][0]['_id']") >/dev/null; req -X POST $B/api/lead-sheets/$SHID/sync >/dev/null; req "$B/api/leads?q=Sheet%20Gamma" | jq_ "len(d['items'])") 0
SH2=$(req -d '{"name":"E2E New only","url":"http://127.0.0.1:3199/sheet.csv","startWith":"new"}' $B/api/lead-sheets)
check "start with new rows only: existing rows not imported" $(echo "$SH2" | jq_ "d['sync']['result']['created']") 0
SH2ID=$(echo "$SH2" | jq_ "d['sheet']['_id']")
printf '1/12,Sheet Delta,98%s04,,Sikkim,2,,\n' $U1 >> $SHEETF
check "…then picks up the next new row" $(req -X POST $B/api/lead-sheets/$SH2ID/sync | jq_ "d['result']['created']") 1
check "same person in both sheets isn't duplicated" $(req -X POST $B/api/lead-sheets/$SHID/sync >/dev/null; req "$B/api/leads?q=98${U1}04" | jq_ "len(d['items'])") 1
check "paused sheet" $(req -X PATCH -d '{"active":false}' $B/api/lead-sheets/$SH2ID | jq_ "d['sheet']['active']") False
TOK=$(req $B/api/lead-sheets | jq_ "[s for s in d['items'] if s['_id']=='$SHID'][0]['pushToken']")
SH3=$(req -d '{"name":"E2E Script","mode":"script","startWith":"all"}' $B/api/lead-sheets)
TOK3=$(echo "$SH3" | jq_ "d['sheet']['pushToken']")
check "Apps Script push with wrong token rejected" $(code -d '{"values":[["Name","Phone"],["X","9800000000"]]}' $B/api/webhooks/sheets/wrongtokenwrongtokenwrong) 401
check "Apps Script push creates leads" $(curl -s -H 'content-type: application/json' -d "{\"values\":[[\"Name\",\"Mobile\",\"Destination\"],[\"Pushed One\",\"97${U1}05\",\"Ladakh\"],[\"Pushed One\",\"97${U1}05\",\"Ladakh\"]]}" $B/api/webhooks/sheets/$TOK3 | jq_ "'%d/%d' % (d['created'], d['skipped'])") 1/1
check "sheet status shows last result" $(req $B/api/lead-sheets | jq_ "[s for s in d['items'] if s['_id']=='$SHID'][0]['lastStatus']") ok
check "bad link stops with a clear error" $(req -X PATCH -d '{"url":"http://127.0.0.1:3199/private"}' $B/api/lead-sheets/$SHID >/dev/null; req -X POST $B/api/lead-sheets/$SHID/sync | jq_ "d['ok']") False
check "file import skips leads already in CRM" $(req -d "{\"headers\":[\"Name\",\"Phone\"],\"rows\":[[\"Sheet Alpha again\",\"98${U1}01\"],[\"File Only\",\"96${U1}06\"]],\"mapping\":{\"name\":\"Name\",\"phone\":\"Phone\"}}" $B/api/leads/import | jq_ "'%d/%d' % (d['created'], d['skipped'])") 1/1
check "file import needs a phone/email column" $(code -d '{"headers":["Name"],"rows":[["A"]],"mapping":{"name":"Name"}}' $B/api/leads/import) 400
for x in $SHID $SH2ID $(echo "$SH3" | jq_ "d['sheet']['_id']"); do req -X DELETE $B/api/lead-sheets/$x >/dev/null; done
fi
echo "Agent permissions"
cp $J $A; J=$(mktemp)
check "agent login" $(code -d '{"email":"priya@demo.aalattravels.in","password":"Demo@1234"}' $B/api/auth/login) 200
echo "Follow-up alerts"
TMR=$(TZ=Asia/Kolkata date -d tomorrow +%Y-%m-%d)
MYLEAD=$(req "$B/api/leads?limit=1" | jq_ "d['items'][0]['_id']")
FUT=$(req -d "{\"title\":\"E2E call tomorrow\",\"type\":\"call\",\"dueAt\":\"${TMR}T11:00:00+05:30\",\"lead\":\"$MYLEAD\"}" $B/api/followups | jq_ "d['followUp']['_id']")
check "tomorrow's follow-up on the dashboard" $(req $B/api/dashboard | jq_ "any(f['_id']=='$FUT' for f in d['alerts']['tomorrow'])") True
check "Tomorrow tab lists it" $(req "$B/api/followups?bucket=tomorrow" | jq_ "any(f['_id']=='$FUT' for f in d['items'])") True
check "tomorrow not counted as 'later'" $(req "$B/api/followups?bucket=upcoming" | jq_ "any(f['_id']=='$FUT' for f in d['items'])") False
N1=$(req $B/api/notifications | jq_ "len([n for n in d['items'] if n['title'].startswith('📋')])")
check "bell gets a daily follow-up summary" $(python3 -c "print($N1 >= 1)") True
check "summary mentions tomorrow" $(req $B/api/notifications | jq_ "any('tomorrow' in n['title'] for n in d['items'] if n['title'].startswith('📋'))") True
check "summary not repeated on the next check" $(req $B/api/notifications | jq_ "len([n for n in d['items'] if n['title'].startswith('📋')])") $N1
if [ $(TZ=Asia/Kolkata date +%H) -ge 17 ]; then check "evening heads-up for tomorrow (after 5 PM)" $(req $B/api/notifications | jq_ "any(n['title'].startswith('⏰ Tomorrow') for n in d['items'])") True; fi
check "agent's alerts only show own follow-ups" $(req $B/api/dashboard | jq_ "all((f.get('assignedTo') or {}).get('name')=='Priya Nair' for k in ['overdue','today','tomorrow'] for f in d['alerts'][k])") True
req -X DELETE $B/api/followups/$FUT >/dev/null
MINE=$(req "$B/api/leads?limit=100" | jq_ "len(set(str(l.get('assignedTo',{}).get('name')) for l in d['items']))")
check "agent sees only own leads" $MINE 1
OTHER=$(curl -s -b $A "$B/api/leads?limit=100" | python3 -c "import json,sys;d=json.load(sys.stdin);print(next(l['_id'] for l in d['items'] if l.get('assignedTo',{}).get('name')=='Arjun Das'))")
check "agent blocked from others' lead" $(code $B/api/leads/$OTHER) 403
check "agent blocked from reports" $(code $B/api/reports) 403
check "agent blocked from sheet settings" $(code $B/api/lead-sheets) 403
check "agent blocked from lead import" $(code -d "{}" $B/api/leads/import) 403
check "agent blocked from sales report" $(code "$B/api/reports/sales?period=week") 403
check "agent cannot change settings" $(code -X PATCH -d '{"company":{"name":"X"}}' $B/api/settings) 403
check "agent blocked from operations" $(code $B/api/tours) 403
check "agent blocked from vendors" $(code $B/api/vendors) 403
check "agent cannot delete lead" $(code -X DELETE $B/api/leads/$OTHER) 403
check "agent cannot bill another agent's lead" $(code -d "{\"lead\":\"$OTHER\",\"issueDate\":\"$TODAY\",\"dueDate\":\"$NEXT\",\"items\":[{\"description\":\"Pkg\",\"quantity\":1,\"rate\":100}]}" $B/api/invoices) 403
echo; echo "PASSED $pass  FAILED $fail"
