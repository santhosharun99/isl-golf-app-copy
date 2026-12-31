-- Three sample events for the LOCAL COPY. Sponsors and players are made up. Run by samples.sh.
begin;
create temp table d as select (now() at time zone 'Asia/Kolkata')::date as t;
create temp table f as select '{"chosen":["holes","rounds","scoring","basis","handicap","team"],"scoring":"stroke","basis":"net","handicap":"admin","allowance":100,"hcp_from_game":true,"tiebreak":"share","categories":[{"id":"low","name":"Handicap 0 to 14","gender":"any","hmin":0,"hmax":14},{"id":"high","name":"Handicap 15 and over","gender":"any","hmin":15,"hmax":54},{"id":"w","name":"Women","gender":"F"}]}'::jsonb as j;
insert into public.cities (name,start_date,end_date,status,venue,city,registration_status,scoring_open,phase,places,start_time,show_home,sort_order,youtube_url,format)
 select 'Sample Open, Kodaikanal',t,t,'live','Kodaikanal Golf Club','Kodaikanal','closed',true,'game',72,'07:00'::time,true,901,'https://www.youtube.com/watch?v=1lyxtRzumFM',j from d,f union all
 select 'Sample Masters, Shillong',t+24,t+25,'upcoming','Shillong Golf Course','Shillong','open',false,'game',60,'07:30',true,902,'https://www.youtube.com/watch?v=tlnm8AriU4I',j from d,f union all
 select 'Sample Cup, Ooty',t-21,t-21,'completed','Ooty Golf Course','Ooty','closed',false,'game',48,'08:00',true,903,'https://www.youtube.com/watch?v=LfzQy1d3raw',j from d,f;
create temp table e as select id,name,case when name like '%Kodai%' then 'live' when name like '%Shillong' then 'next' else 'done' end k from public.cities where name in ('Sample Open, Kodaikanal','Sample Masters, Shillong','Sample Cup, Ooty');
insert into public.holes (city_id,hole,par,stroke_index,yards) select e.id,h,(array[4,4,3,5,4,4,3,4,5,4,3,4,5,4,4,3,4,5])[h],(array[7,3,17,11,5,9,15,1,13,8,16,4,12,10,2,18,6,14])[h],
  jsonb_build_object('black',(array[402,418,176,531,388,395,165,436,512,410,182,421,525,372,440,158,405,518])[h],'blue',(array[376,390,158,502,361,370,148,405,488,384,160,393,498,350,411,140,379,490])[h]) from e, generate_series(1,18) h;

-- players, the same twelve in the event being played and the finished one
create temp table p (n int, nm text, hc int, g text, club text);
insert into p values (1,'Arjun Sample',14,'M','Pune'),(2,'Meera Sample',18,'F','Chennai'),(3,'Vikram Sample',9,'M','Bengaluru'),(4,'Kavya Sample',22,'F','Mumbai'),(5,'Rohan Sample',6,'M','Delhi'),(6,'Anand Sample',12,'M','Kochi'),(7,'Priya Sample',16,'F','Hyderabad'),(8,'Suresh Sample',20,'M','Coimbatore'),(9,'Nikhil Sample',11,'M','Kolkata'),(10,'Farah Sample',24,'F','Lucknow'),(11,'Joseph Sample',8,'M','Mysuru'),(12,'Harish Sample',15,'M','Jaipur');
insert into auth.users (instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change_token_new,email_change)
 select '00000000-0000-0000-0000-000000000000',gen_random_uuid(),'authenticated','authenticated','sample-'||n||'@players.islgolf.app',extensions.crypt(:'pass',extensions.gen_salt('bf')),now(),'{"provider":"email","providers":["email"]}','{}',now(),now(),'','','','' from p;
insert into auth.identities (id,user_id,provider_id,provider,identity_data,created_at,updated_at) select gen_random_uuid(),id,id::text,'email',jsonb_build_object('sub',id::text,'email',email),now(),now() from auth.users where email ~ '^sample-[0-9]+@players\.islgolf\.app$';
insert into public.participants (city_id,full_name,login_id,playing_handicap,hcp_mode,gender,home_club) select e.id,nm,'sample-'||n,hc,'set',g,club from e,p where e.k<>'next' order by e.id,n;
insert into public.tee_groups (city_id,day,round,group_no,start_time,start_hole,members) select e.id,1,1,x.i,'07:00',(array[14,1,5])[x.i],(select array_agg(q.id order by q.id) from public.participants q join p on q.login_id='sample-'||p.n where q.city_id=e.id and (p.n-1)/4=x.i-1) from e, generate_series(1,3) x(i) where e.k<>'next';
-- strokes: spread like a real round. In the event being played, group 1 has played five holes and the others more
insert into public.hole_scores (participant_id,round,hole,strokes) select q.id,1,h.hole,
   greatest(2,h.par + case when (p.n*7+h.hole*5+(p.n*h.hole)%11)%18 < p.hc%18 then 1 else 0 end + case when p.hc>=18 then 1 else 0 end + case when (p.n*5+h.hole*3)%13=0 then 1 when (p.n*3+h.hole*7)%11=0 then -1 else 0 end)
  from e join public.participants q on q.city_id=e.id join p on q.login_id='sample-'||p.n join public.holes h on h.city_id=e.id join public.tee_groups g on q.id = any(g.members)
  where e.k='done' or (h.hole-g.start_hole+18)%18 < (array[5,18,12])[g.group_no];

-- sponsors, in every place
insert into public.event_sponsors (city_id,name,title,logo_path,sort) select e.id,x.n,x.t,e.id||'/'||x.f||'.png',x.s from e, (values ('Aurum Bank','Title sponsor','aurum',0),('Northpeak Motors','Car partner','northpeak',1),('Kaveri Water','Water partner','kaveri',2),('Tanpura Watches','Time partner','tanpura',3),('Tamarind Stays','Hotel partner','tamarind',4)) x(n,t,f,s) where e.k='live' or (e.k='next' and x.s<3) or (e.k='done' and x.s in (0,3,4));
insert into public.sponsor_places (city_id,place,hole,sponsor_id,mode,flyer_path) select e.id,x.place,x.hole,s.id,x.mode,case when x.f<>'' then e.id||'/'||x.f||'.jpg' end from e join (values (5,0,'Northpeak Motors','flyer','flyer-motors'),(7,0,'Kaveri Water','flyer','flyer-water'),(6,0,'Tanpura Watches','logo',''),(4,14,'Kaveri Water','logo',''),(4,3,'Northpeak Motors','logo','')) x(place,hole,n,mode,f) on e.k='live' join public.event_sponsors s on s.city_id=e.id and s.name=x.n;

insert into public.registrations (city_id,full_name,mobile,email,handicap,gender,home_club) select e.id,x.n,x.m,x.e,x.h,x.g,x.c from e, (values ('Ravi Sample','+910000000001','ravi@example.com',12.0,'M','Guwahati Golf Club'),('Leela Sample','+910000000002','leela@example.com',19.4,'F','Shillong Golf Club'),('Dev Sample','+910000000003',null,7.0,'M','Tollygunge Club')) x(n,m,e,h,g,c) where e.k='next';
insert into public.event_media (city_id,path,caption,sort) select e.id,e.id||'/photo-'||x.i||'.jpg',x.c,x.i from e, (values
  (1,'A freshly cut green at Kodaikanal Golf Club. Photo: Marcus334, CC BY-SA 3.0'),(2,'The stream at hole 10, Kodaikanal Golf Club. Photo: Marcus334, CC BY-SA 3.0'),(3,'Players at Ooty Golf Course. Photo: Shareef Taliparamba, CC BY-SA 2.0'),(4,'View of Nandi Hills. Photo: Wise Droid, CC BY-SA 4.0')) x(i,c) where e.k<>'next' or x.i=3;
commit;
