import json, socket, subprocess, sys
profile='(version 1) (allow default) (deny network-outbound) (allow network-outbound (remote ip "localhost:*"))'
connect='import socket,sys; socket.create_connection((sys.argv[1],int(sys.argv[2])),1).close()'
invoke=['/usr/bin/sandbox-exec','-p',profile,sys.executable,'-c',connect]
with socket.socket() as server:
 server.bind(('127.0.0.1',0))
 server.listen()
 local=subprocess.run([*invoke,'127.0.0.1',str(server.getsockname()[1])],capture_output=True)
external=subprocess.run([*invoke,'192.0.2.1','80'],capture_output=True)
result={'sandbox_profile':profile,'ipv4_loopback_connection_allowed':local.returncode==0,
        'external_test_net_connection_denied_by_os':b'Operation not permitted' in external.stderr}
assert all(value for value in result.values()),result
print(json.dumps(result,indent=2))
