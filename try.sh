bash -c 'python3 -c "import time; time.sleep(60)" planted-21 >/dev/null 2>&1 &'
sleep 1
uname -s
ps -axo pid,ppid,etime,rss,command | grep -E 'node|git|python|bash' | grep planted-21 | grep -v grep
ps -axo pid,ppid,etime,rss,command | head -1
K=$(ps -axo pid,command | grep planted-21 | grep -v grep | awk '{print $1}' | head -1)
kill $K; sleep 1; if ps -p $K >/dev/null; then echo still; exit 1; else echo ended; fi
